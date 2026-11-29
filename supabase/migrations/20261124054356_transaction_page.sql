-- Return one page and its filtered totals from the same database snapshot.
-- Underlying tables keep their authenticated SELECT policies.
create function public.tracker_transaction_page(
  p_business uuid, p_from date, p_to date, p_kind text,
  p_category text, p_status text, p_query text, p_sort text, p_page integer
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  needle text := lower(trim(coalesce(p_query, '')));
  result jsonb;
begin
  if p_kind is null or p_kind not in ('sales','expenses')
     or p_sort is null or p_sort not in ('date-asc','date-desc','amount-asc','amount-desc')
     or p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to - p_from >= 365 or length(needle) > 100 then
    raise exception 'Invalid transaction filters' using errcode = '22023';
  end if;

  with entries as (
    select s.id, s.business_date as date, v.method, v.category, v.category_id, v.amount,
           'collected' as status, s.recorded_by, s.notes, null::text as vendor,
           null::numeric as quantity, null::text as unit, false as has_receipt
    from public.daily_sales s
    cross join lateral (values
      ('cash','Cash','cash',s.cash_collected),
      ('upi','UPI','upi',s.upi_collected),
      ('cash','Sales Cash Expenses','sales_cash_expenses',s.sales_cash_expenses)
    ) v(method,category,category_id,amount)
    where p_kind = 'sales' and s.business_id = p_business and s.business_date between p_from and p_to and v.amount > 0
    union all
    select e.id, e.business_date, e.payment_method, c.name, e.category_id::text, e.amount,
           e.payment_status, e.recorded_by, e.notes, e.vendor_name, e.quantity, e.unit, e.receipt_path is not null
    from public.expenses e
    join public.expense_categories c on c.business_id = e.business_id and c.id = e.category_id
    where p_kind = 'expenses' and e.business_id = p_business and e.business_date between p_from and p_to and e.voided_at is null
  ), named as (
    select e.*, coalesce(p.full_name,'Former staff') as recorded_name
    from entries e left join public.profiles p on p.id = e.recorded_by
    where (coalesce(p_category,'') in ('','all') or e.category_id = p_category)
      and (coalesce(p_status,'') in ('','all') or e.status = p_status)
  ), filtered as materialized (
    select * from named where needle = '' or exists (
      select 1 from unnest(array[date::text, category, replace(method,'_',' '), status,
        recorded_name, vendor, notes, trim_scale(amount)::text]) field
      where strpos(lower(field), needle) > 0
    )
  ), stats as (
    select count(*) as count, coalesce(sum(amount),0) as total,
           coalesce(sum(amount) filter (where status='paid'),0) as paid,
           least(greatest(coalesce(p_page,1),1),greatest((count(*)+14)/15,1)) as page
    from filtered
  ), numbered as (
    select f.*, row_number() over (order by
      case when p_sort='date-asc' then date end asc, case when p_sort='date-desc' then date end desc,
      case when p_sort='amount-asc' then amount end asc, case when p_sort='amount-desc' then amount end desc,
      id, method, category_id) as position
    from filtered f
  ), page_rows as (
    select * from numbered order by position limit 15 offset (select (page-1)*15 from stats)
  )
  select jsonb_build_object('page', s.page, 'count', s.count, 'total', s.total, 'paid', s.paid,
    'rows', coalesce((select jsonb_agg((to_jsonb(r) - 'position') || jsonb_build_object('locked', coalesce(c.status='locked',false)) order by r.position)
      from page_rows r left join public.daily_closings c on c.business_id=p_business and c.business_date=r.date), '[]'::jsonb))
  into result from stats s;
  return result;
end $$;
revoke all on function public.tracker_transaction_page(uuid,date,date,text,text,text,text,text,integer) from public, anon;
grant execute on function public.tracker_transaction_page(uuid,date,date,text,text,text,text,text,integer) to authenticated;
