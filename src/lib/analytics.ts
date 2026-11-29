import type { Ledger } from "./types";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const money = (rupees: number) => inr.format(rupees);
export const paise = (rupees: number) => Math.round(rupees * 100);
export function todayISO(timezone = "Asia/Kolkata", now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {timeZone: timezone, year:"numeric", month:"2-digit", day:"2-digit"}).format(now);
}
export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = new Date(value + "T12:00:00Z");
  return !Number.isNaN(+stamp) && stamp.toISOString().slice(0,10) === value;
}
export function shiftDate(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
export function displayDate(iso: string, options: Intl.DateTimeFormatOptions = {day:"numeric", month:"short", year:"numeric"}) {
  return new Intl.DateTimeFormat("en-IN",{...options,timeZone:"UTC"}).format(new Date(iso+"T12:00:00Z"));
}
export function summarize(data: Ledger, from: string, to: string) {
  const included = (d: string) => d >= from && d <= to;
  let cash=0, upi=0, salesCashExpenses=0, opening=0, adjustments=0, paid=0, due=0, pending=0, cashPaid=0, expenseCount=0;
  const byCategory = new Map<string,number>();
  for (const row of data.sales) {
    if (!included(row.business_date)) continue;
    cash += paise(row.cash_collected);
    upi += paise(row.upi_collected);
    salesCashExpenses += paise(row.sales_cash_expenses??0);
    opening += paise(row.opening_float);
  }
  for (const row of data.expenses) {
    if (row.voided_at || !included(row.business_date)) continue;
    const amount = paise(row.amount);
    expenseCount++;
    byCategory.set(row.category_id,(byCategory.get(row.category_id)??0)+amount);
    if (row.payment_status==="paid") {
      paid += amount;
      if(row.payment_method==="cash") cashPaid += amount;
    } else if(row.payment_status==="pending") pending += amount;
    else due += amount;
  }
  for (const row of data.ledger) if (included(row.business_date)) {
    adjustments += paise(row.amount) * (row.transaction_type==="cash_in" ? 1 : -1);
  }
  const recorded = paid + pending + due;
  const expected = opening + cash - cashPaid - salesCashExpenses + adjustments;
  const counts = data.reconciliations.filter(row=>included(row.business_date));
  const activeDates = new Set([...data.sales,...data.ledger,...data.expenses.filter(row=>!row.voided_at),...counts].map(row=>row.business_date).filter(included));
  const actual = counts.length && counts.length === activeDates.size ? counts.reduce((sum,row)=>sum+paise(row.actual_amount),0) : null;
  const index = new Map(data.categories.map(c=>[c.id,c]));
  const categories = Array.from(byCategory,([id,amount])=>({id,name:index.get(id)?.name??"Archived category",color:index.get(id)?.color??"#767988",amount:amount/100,percent:recorded?amount*100/recorded:0})).sort((a,b)=>b.amount-a.amount || a.name.localeCompare(b.name));
  return {cash:cash/100,upi:upi/100,sales:(cash+upi)/100,salesCashExpenses:salesCashExpenses/100,fullSales:(cash+upi+salesCashExpenses)/100,opening:opening/100,adjustments:adjustments/100,recorded:recorded/100,paid:paid/100,pending:pending/100,due:due/100,cashPaid:cashPaid/100,surplus:(cash+upi-recorded-salesCashExpenses)/100,expected:expected/100,actual:actual===null?null:actual/100,variance:actual===null?null:(actual-expected)/100,expenseCount,categories};
}
export function dailySeries(data: Ledger, from: string, to: string) {
  const buckets = new Map<string,{date:string;cash:number;upi:number;salesCashExpenses:number;fullSales:number;sales:number;recorded:number;paid:number;surplus:number}>();
  for(let date=from;date<=to;date=shiftDate(date,1)) buckets.set(date,{date,cash:0,upi:0,salesCashExpenses:0,fullSales:0,sales:0,recorded:0,paid:0,surplus:0});
  for(const sale of data.sales) {
    const point=buckets.get(sale.business_date);
    if(point) {
      point.cash+=paise(sale.cash_collected);
      point.upi+=paise(sale.upi_collected);
      point.salesCashExpenses+=paise(sale.sales_cash_expenses??0);
    }
  }
  for(const expense of data.expenses) {
    const point=buckets.get(expense.business_date);
    if(point && !expense.voided_at) { point.recorded+=paise(expense.amount); if(expense.payment_status==="paid") point.paid+=paise(expense.amount); }
  }
  return Array.from(buckets.values(),p=>({...p,cash:p.cash/100,upi:p.upi/100,salesCashExpenses:p.salesCashExpenses/100,sales:(p.cash+p.upi)/100,fullSales:(p.cash+p.upi+p.salesCashExpenses)/100,recorded:p.recorded/100,paid:p.paid/100,surplus:(p.cash+p.upi-p.recorded-p.salesCashExpenses)/100}));
}

export function dashboardSnapshot(data:Ledger, day:string) {
  const previous=shiftDate(day,-1);
  const priorSale=data.sales.find(s=>s.business_date===previous);
  let lastUpdated:string|null=null;
  for(const entries of [data.sales,data.expenses,data.ledger,data.reconciliations]) {
    for(const entry of entries) {
      if(entry.business_date!==day) continue;
      const stamp="updated_at" in entry ? String(entry.updated_at) : entry.created_at;
      if(!lastUpdated || stamp>lastUpdated) lastUpdated=stamp;
    }
  }
  return {
    total:summarize(data,day,day),
    previousFullSales:priorSale?(paise(priorSale.cash_collected)+paise(priorSale.upi_collected)+paise(priorSale.sales_cash_expenses??0))/100:null,
    series:dailySeries(data,shiftDate(day,-29),day).map(({date,cash,upi,salesCashExpenses,fullSales,recorded})=>({date,cash,upi,salesCashExpenses,fullSales,recorded})),
    locked:data.closings.some(c=>c.business_date===day && c.status==="locked"),
    updated:lastUpdated,
  };
}

export function reconciliationRows(data:Ledger, from:string, to:string) {
  // Group once so that the screen and both exports use the same daily formula.
  const days=new Map<string,Ledger>();
  function forDay(date:string) {
    if(date<from || date>to) return;
    let bucket=days.get(date);
    if(!bucket) {
      bucket={sales:[],expenses:[],ledger:[],reconciliations:[],closings:[],categories:[],people:[]};
      days.set(date,bucket);
    }
    return bucket;
  }
  for(const sale of data.sales) forDay(sale.business_date)?.sales.push(sale);
  for(const adjustment of data.ledger) forDay(adjustment.business_date)?.ledger.push(adjustment);
  for(const count of data.reconciliations) forDay(count.business_date)?.reconciliations.push(count);
  for(const expense of data.expenses) {
    if(!expense.voided_at && expense.payment_method==="cash" && expense.payment_status==="paid")
      forDay(expense.business_date)?.expenses.push(expense);
  }
  return Array.from(days.keys()).sort().map(date=>({date,...summarize(days.get(date)!,date,date)}));
}
