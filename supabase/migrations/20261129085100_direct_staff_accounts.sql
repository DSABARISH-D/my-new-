alter table public.profiles
  add column phone text check (phone is null or length(phone) between 7 and 24),
  add column email_verified boolean not null default false,
  add column must_change_password boolean not null default false;

update public.profiles p
set phone = nullif(trim(u.raw_user_meta_data->>'phone'), ''),
    email_verified = u.email_confirmed_at is not null,
    must_change_password = coalesce(u.raw_app_meta_data->'must_change_password','false'::jsonb) = 'true'::jsonb
from auth.users u
where u.id = p.id;

create or replace function tracker_private.sync_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.email is not null then
    insert into public.profiles(id,email,full_name,phone,email_verified,must_change_password)
      values(
        new.id,
        new.email,
        left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),split_part(new.email,'@',1)),120),
        nullif(trim(new.raw_user_meta_data->>'phone'),''),
        new.email_confirmed_at is not null,
        coalesce(new.raw_app_meta_data->'must_change_password','false'::jsonb) = 'true'::jsonb
      )
      on conflict(id) do update set
        email=excluded.email,
        full_name=excluded.full_name,
        phone=excluded.phone,
        email_verified=excluded.email_verified,
        must_change_password=excluded.must_change_password,
        updated_at=now();
  end if;
  return new;
end $$;

drop trigger tracker_auth_profile on auth.users;
create trigger tracker_auth_profile after insert or update of email,raw_user_meta_data,raw_app_meta_data,email_confirmed_at
  on auth.users for each row execute function tracker_private.sync_profile();

drop trigger tracker_invite_only on auth.users;
create constraint trigger tracker_staff_provisioned after insert on auth.users
  deferrable initially deferred for each row execute function tracker_private.require_provisioned_account();

create or replace function tracker_private.require_provisioned_account() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from auth.users where id=new.id and invited_at is null
    and (raw_app_meta_data->'staff_provisioned') is distinct from 'true'::jsonb) then
    raise exception 'A staff account must be provisioned by an administrator';
  end if;
  return null;
end $$;

drop function public.tracker_invite_allowed(uuid);
drop function tracker_private.invite_allowed(uuid);
drop function tracker_private.reserve_verified_invitation(uuid);
drop table tracker_private.invite_attempts;

create table tracker_private.staff_creation_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses on delete cascade,
  attempted_at timestamptz not null default now()
);
create index staff_creation_window on tracker_private.staff_creation_attempts(business_id,attempted_at);

create or replace function tracker_private.save_settings(b uuid,action text,d jsonb,r text) returns uuid
language plpgsql set search_path='' as $$
declare
  target_id uuid;
  target_user uuid;
  existing_role text;
begin
  if action='preferences' then
    insert into public.user_preferences(user_id,reminders_enabled,notifications_enabled)
      values(auth.uid(),(d->>'reminders_enabled')::boolean,(d->>'notifications_enabled')::boolean)
      on conflict (user_id) do update set reminders_enabled=excluded.reminders_enabled,
        notifications_enabled=excluded.notifications_enabled,updated_at=now();
    return auth.uid();
  end if;
  if r<>'owner' then raise exception 'Owner access required'; end if;
  case action
  when 'business' then
    update public.businesses set name=trim(d->>'name'),phone=nullif(trim(d->>'phone'),''),
      address=nullif(trim(d->>'address'),''),gstin=nullif(upper(trim(d->>'gstin')),''),updated_at=now() where id=b;
    return b;
  when 'category' then
    if nullif(d->>'id','') is null then
      insert into public.expense_categories(business_id,name,color,active)
        values(b,trim(d->>'name'),d->>'color',coalesce((d->>'active')::boolean,true)) returning id into target_id;
    else
      update public.expense_categories set name=trim(d->>'name'),color=d->>'color',active=(d->>'active')::boolean,updated_at=now()
        where business_id=b and id=(d->>'id')::uuid returning id into strict target_id;
    end if;
  when 'member' then
    target_user := (d->>'user_id')::uuid;
    if not exists(
      select 1 from auth.users u join public.profiles p on p.id=u.id
      where u.id=target_user and u.deleted_at is null
        and u.raw_app_meta_data->'staff_provisioned'='true'::jsonb
    ) then
      raise exception 'Staff account was not provisioned by the administrator';
    end if;
    select role into existing_role from public.business_memberships
      where business_id=b and user_id=target_user for update;
    if target_user=auth.uid() or existing_role='owner'
      or d->>'role' is null or d->>'role' not in ('manager','staff','viewer') then
      raise exception 'Ownership cannot be changed here';
    end if;
    insert into public.business_memberships(business_id,user_id,role,active)
      values(b,target_user,d->>'role',coalesce((d->>'active')::boolean,true))
      on conflict(business_id,user_id) do update
      set role=excluded.role,active=excluded.active,updated_at=now()
      returning id into target_id;
  else raise exception 'Unknown settings action';
  end case;
  return target_id;
end $$;

create function tracker_private.staff_creation_allowed(b uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or tracker_private.member_role(b) is distinct from 'owner' then
    raise exception 'Owner access required';
  end if;
  perform tracker_private.require_recent_password();
  perform pg_advisory_xact_lock(hashtextextended(b::text,2));
  delete from tracker_private.staff_creation_attempts
    where business_id=b and attempted_at < now()-interval '15 minutes';
  if (select count(*) from tracker_private.staff_creation_attempts where business_id=b)>=10 then
    return false;
  end if;
  insert into tracker_private.staff_creation_attempts(business_id) values(b);
  return true;
end $$;

create function public.tracker_staff_creation_allowed(p_business_id uuid) returns boolean
language sql security invoker set search_path='' as $$
  select tracker_private.staff_creation_allowed(p_business_id)
$$;

create or replace function tracker_private.write_record(b uuid, action text, d jsonb, request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if action='member_email' then
    raise exception 'Email-based staff invitations are no longer supported';
  end if;
  if action in ('business', 'category', 'member', 'reopen') then
    perform tracker_private.require_recent_password();
  end if;
  return tracker_private.write_verified_record(b, action, d, request);
end $$;

revoke all on function tracker_private.staff_creation_allowed(uuid) from public,anon,authenticated;
revoke all on function public.tracker_staff_creation_allowed(uuid) from public,anon,authenticated;
grant execute on function tracker_private.staff_creation_allowed(uuid),
  public.tracker_staff_creation_allowed(uuid) to authenticated;
