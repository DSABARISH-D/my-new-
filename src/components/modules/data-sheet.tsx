import Link from "next/link";
import { money } from "@/lib/analytics";
import type { SheetFilters, TransactionPage } from "@/lib/transactions";
import type { Category } from "@/lib/types";
import { type Context,type Query,canEditExpense,titleCase,methodTitle,canManage,canWrite,displayDate } from "./model";
import { Heading,Panel,Field,RangeFilter,Metric,Empty,ExportButtons } from "./shared";
import { RecordDetails } from "./record-details";

export function DataSheet({ctx,data,filters,categories,today,dates,query}:{ctx:Context;data:TransactionPage;filters:SheetFilters;categories:Category[];today:string;dates:{from:string;to:string};query:Query}) {
  const {kind}=filters;
  const {rows,count,page}=data;
  const pageSize=15,pages=Math.max(1,Math.ceil(count/pageSize));
  const buildUrl=(changes:Record<string,string>)=>{const p=new URLSearchParams();for(const [k,v] of Object.entries(query))if(typeof v==="string"&&v)p.set(k,v);for(const [k,v] of Object.entries(changes))if(v)p.set(k,v);else p.delete(k);return "/data-sheet?"+p;};
  return   <main className="mod"><Heading title="Data Sheet" description="Review, search and export recorded transactions.">{canManage(ctx)&&<ExportButtons params={{...dates,...filters,title:kind==="sales"?"Sales and cash expense entries":"Expense transactions"}}/>}</Heading>
    <Panel title="Transaction history" aside={<nav className="mod-tabs" aria-label="Transaction type">{(["sales","expenses"] as const).map(t=><Link key={t} className={kind===t?"on":""} href={buildUrl({kind:t,status:"",category:"",page:""})}>{titleCase(t)}</Link>)}</nav>}>
      <RangeFilter today={today} query={query}><input type="hidden" name="kind" value={kind}/><Field label="Search"><input type="search" name="q" maxLength={100} placeholder="Find a transaction" defaultValue={filters.q}/></Field>
      <Field label={kind==="sales"?"Sales entry":"Category"}><select name="category" defaultValue={filters.category}><option value="">All</option>{kind==="sales"?<><option value="cash">Cash</option><option value="upi">UPI</option><option value="sales_cash_expenses">Sales Cash Expenses</option></>:categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Status"><select name="status" defaultValue={filters.status}><option value="">All statuses</option>{(kind==="sales"?["collected"]:["paid","pending","due"]).map(s=><option key={s} value={s}>{titleCase(s)}</option>)}</select></Field><Field label="Sort by"><select name="sort" defaultValue={filters.sort}><option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option><option value="amount-desc">Highest amount</option><option value="amount-asc">Lowest amount</option></select></Field></RangeFilter>
      <div className="mod-meta">{displayDate(dates.from)} – {displayDate(dates.to)}<span>·</span>{count} transactions</div>
      {!count?<Empty title="No matching transactions" detail="Try a different date range or filter."/>:<div className="mod-scroll"><table><thead><tr><th>Date</th><th>{kind==="sales"?"Sales entry":"Category"}</th><th>Amount</th>{kind==="expenses"&&<th>Method</th>}<th>Status</th><th>Recorded by</th><th>Actions</th></tr></thead><tbody>{rows.map(row=>{
        const {locked}=row;
        const editable=kind==="sales"?canWrite(ctx):canEditExpense(ctx,row);
        const edit=editable&&!locked?(kind==="sales"?"/sales?date="+row.date:"/expenses?"+new URLSearchParams({date:row.date,edit:row.id})):undefined;
        const details:[string,string][]=[["Business date",displayDate(row.date)],["Amount",money(row.amount)],["Status",titleCase(row.status)],["Payment method",methodTitle(row.method)],["Recorded by",row.recorded_name],["Day status",locked?"Locked":"Open"],["Notes",row.notes||"—"]];
        if(kind==="expenses"){details.push(["Vendor",row.vendor||"—"],["Quantity",row.quantity!=null?[String(row.quantity),row.unit].filter(Boolean).join(" "):"—"]);}
        return <tr key={row.id+row.category_id}><td>{displayDate(row.date)}</td><td>{row.category}</td><td className="mod-currency">{money(row.amount)}</td>{kind==="expenses"&&<td>{methodTitle(row.method)}</td>}<td><span className={"mod-badge "+(["collected","paid"].includes(row.status)?"green":"amber")}>{titleCase(row.status)}</span></td><td>{row.recorded_name}</td><td><RecordDetails title={row.category} details={details} edit={edit} receipt={row.has_receipt?"/api/receipts/"+row.id:undefined}/></td></tr>;
      })}</tbody></table></div>}
      <div className="mod-pager"><small>{count?"Showing "+((page-1)*pageSize+1)+"–"+Math.min(page*pageSize,count)+" of "+count:"0 transactions"}</small><div className="mod-tools">{page>1&&<Link className="mod-btn" href={buildUrl({page:String(page-1)})}>Previous</Link>}{pages>1&&<span>Page {page} of {pages}</span>}{page<pages&&<Link className="mod-btn" href={buildUrl({page:String(page+1)})}>Next</Link>}</div></div>
      <div className="mod-metrics"><Metric tone="accent" label={kind==="sales"?"Custom Full Sales":"Total recorded expenses"} value={money(data.total)}/>{kind==="expenses"&&<Metric label="Total paid expenses" value={money(data.paid)}/>}<Metric label="Transactions" value={String(count)}/></div>
    </Panel></main>;
}

export function DataSheetUnavailable({retryHref}:{retryHref:string}) {
    return <main className="mod">
      <Heading title="Data Sheet unavailable" description="The required read-only database query is missing from this Supabase project."/>
      <Panel title="Database setup required">
        <div className="mod-status fail" role="alert">
          <span>Apply the existing migration <code>supabase/migrations/20261124054356_transaction_page.sql</code> to the configured project, then retry. No financial records are changed by this migration.</span>
        </div>
        <div className="mod-submit" style={{marginTop:"14px"}}>
          <Link className="mod-btn primary" href={retryHref}>Retry Data Sheet</Link>
        </div>
      </Panel>
    </main>;
}

