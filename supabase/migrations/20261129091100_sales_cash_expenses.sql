-- Keep Sales-page cash expenses separate from categorized Expense-page records.
alter table public.daily_sales
  add column sales_cash_expenses numeric(12,2) not null default 0
    check (sales_cash_expenses between 0 and 9999999999.99);

create or replace function tracker_private.save_sales(b uuid,day date,d jsonb) returns uuid
language plpgsql set search_path='' as $$
declare
  sale public.daily_sales;
  cash numeric := tracker_private.money(d->>'cash_collected');
  upi numeric := tracker_private.money(d->>'upi_collected');
  opening numeric := tracker_private.money(coalesce(d->>'opening_float','0'));
  sales_expenses numeric := tracker_private.money(coalesce(d->>'sales_cash_expenses','0'));
  expected numeric;
begin
  select * into sale from public.daily_sales where business_id=b and business_date=day;
  perform tracker_private.assert_revision(coalesce(sale.version,0),d);
  insert into public.daily_sales(business_id,business_date,cash_collected,upi_collected,opening_float,
    sales_cash_expenses,notes,recorded_by)
    values(b,day,cash,upi,opening,sales_expenses,nullif(d->>'notes',''),auth.uid())
    on conflict (business_id,business_date) do update set
      cash_collected=excluded.cash_collected,upi_collected=excluded.upi_collected,
      opening_float=excluded.opening_float,sales_cash_expenses=excluded.sales_cash_expenses,
      notes=excluded.notes,version=public.daily_sales.version+1,updated_at=now()
    returning * into sale;
  if d ? 'actual_amount' then
    if nullif(d->>'actual_amount','') is null then
      delete from public.cash_reconciliations where business_id=b and business_date=day;
    else
      expected := opening+cash-sales_expenses -
        (select coalesce(sum(amount),0) from public.expenses where business_id=b and business_date=day and voided_at is null
          and payment_status='paid' and payment_method='cash') +
        (select coalesce(sum(case transaction_type when 'cash_in' then amount else -amount end),0)
          from public.petty_cash_ledger where business_id=b and business_date=day);
      insert into public.cash_reconciliations(business_id,business_date,expected_amount,actual_amount,recorded_by)
        values(b,day,expected,tracker_private.money(d->>'actual_amount'),auth.uid())
        on conflict(business_id,business_date) do update set actual_amount=excluded.actual_amount,
          expected_amount=excluded.expected_amount,updated_at=now();
    end if;
  end if;
  return sale.id;
end $$;
