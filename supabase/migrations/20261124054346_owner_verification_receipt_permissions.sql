-- The application creates immutable receipt names. Existing linked receipts stay readable.
drop policy tracker_owner_replaces_receipt on storage.objects;
drop policy tracker_owner_deletes_receipt on storage.objects;
alter policy tracker_insert_receipt on storage.objects with check (
  bucket_id = 'receipts'
  and name ~ '^[^/]+/[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|pdf)$'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and exists (
    select 1 from public.business_memberships m
    where m.user_id = (select auth.uid()) and m.active
      and m.business_id::text = split_part(name, '/', 1)
      and m.role in ('owner', 'manager', 'staff')
  )
);
update storage.buckets set file_size_limit = 3145728 where id = 'receipts';

-- Identity distinguishes two reservations made by one business at the same instant.
alter table tracker_private.invite_attempts add column id bigint generated always as identity primary key;

-- PostgREST supplies the verified token's authentication events. A token refresh
-- changes iat but does not restart the password-verification window.
create function tracker_private.require_recent_password() returns void
language plpgsql stable security invoker set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if not exists (
    select 1 from jsonb_array_elements(claims->'amr') entry
    where entry->>'method' = 'password'
      and (entry->>'timestamp')::numeric between extract(epoch from now() - interval '15 minutes')
                                            and extract(epoch from now())
  ) then
    raise exception using errcode = 'P0401', message = 'Confirm your password before making this owner change.';
  end if;
end $$;
revoke all on function tracker_private.require_recent_password() from public, anon, authenticated;

-- Keep the existing transaction, membership lock, role checks, and replay semantics
-- together in the original implementations. Only the checked entry points are callable.
alter function tracker_private.write_record(uuid,text,jsonb,uuid) rename to write_verified_record;
revoke all on function tracker_private.write_verified_record(uuid,text,jsonb,uuid) from public, anon, authenticated;
create function tracker_private.write_record(b uuid, action text, d jsonb, request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if action in ('business', 'category', 'member', 'member_email', 'reopen') then
    perform tracker_private.require_recent_password();
  end if;
  return tracker_private.write_verified_record(b, action, d, request);
end $$;

alter function tracker_private.invite_allowed(uuid) rename to reserve_verified_invitation;
revoke all on function tracker_private.reserve_verified_invitation(uuid) from public, anon, authenticated;
create function tracker_private.invite_allowed(b uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform tracker_private.require_recent_password();
  return tracker_private.reserve_verified_invitation(b);
end $$;
revoke all on function tracker_private.write_record(uuid,text,jsonb,uuid), tracker_private.invite_allowed(uuid)
  from public, anon, authenticated;
grant execute on function tracker_private.write_record(uuid,text,jsonb,uuid), tracker_private.invite_allowed(uuid)
  to authenticated;

-- Some hosted projects install this DDL event handler. The platform trigger
-- keeps its binding while API roles lose permission to call the function.
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_event_trigger t
    join pg_catalog.pg_proc p on p.oid = t.evtfoid
    where p.oid = to_regprocedure('public.rls_auto_enable()')
      and p.prorettype = 'pg_catalog.event_trigger'::regtype
  ) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
