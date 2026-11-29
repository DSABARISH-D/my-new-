import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseConfig } from "./config";
import { serverClient } from "./supabase";
import { incident } from "./monitor";
import { validateRange } from "./validation";
import type { Business, Context, Ledger, Member, Person, Role, StaffData } from "./types";
import type { SheetFilters, TransactionPage } from "./transactions";

type BackendError = { code?: string; message: string };
export function checked<T>(data:T|null,error:BackendError|null,operation:string):T {
  if(error || data===null) {
    const ref = incident(operation,error?.code);
    throw new Error("The database could not complete the request. Reference " + ref);
  }
  return data;
}

export const sessionContext = cache(async (): Promise<{context:Context|null;reason:"configuration"|"session"|"staff"|"password"|null}> => {
  if (!supabaseConfig()) return {context:null,reason:"configuration"};
  const db=await serverClient();
  const {data:{user},error:authError}=await db.auth.getUser();
  if (authError && "status" in authError && authError.status && authError.status >= 500) {
    throw new Error("The sign-in service is unavailable. Please try again.");
  }
  if (!user) return {context:null,reason:"session"};
  const [membership,profile,prefs] = await Promise.all([
    db.from("business_memberships").select("role,business:businesses!inner(id,name,timezone,phone,address,gstin)").eq("user_id",user.id).eq("active",true).order("created_at").order("id").limit(1).maybeSingle(),
    db.from("profiles").select("id,email,full_name,must_change_password").eq("id",user.id).maybeSingle(),
    db.from("user_preferences").select("reminders_enabled,notifications_enabled").eq("user_id",user.id).maybeSingle(),
  ]);
  if(membership.error || profile.error || prefs.error) {
    checked(null,membership.error || profile.error || prefs.error,"read_session_context");
  }
  if (!membership.data) return {context:null,reason:"staff"};
  if(profile.data?.must_change_password)return {context:null,reason:"password"};
  // The FK from each membership points to one business. The untyped client
  // cannot infer a to-one embed from the PostgREST schema.
  const business = membership.data.business as unknown as Business;
  return {context: {
    user: profile.data as Person ?? {id:user.id,email:user.email||"",full_name:user.email?.split("@")[0]||"Staff"},
    role:membership.data.role as Role,
    preferences: prefs.data ?? {reminders_enabled:true,notifications_enabled:true},
    business,
  },reason:null};
});

export const requireContext = cache(async ():Promise<Context> => {
  const result=await sessionContext();
  if (!result.context) {
    if(result.reason==="password") redirect("/reset-password");
    redirect(result.reason==="session" ? "/login" : "/login?reason="+result.reason);
  }
  return result.context;
});

type PageRequest = (start:number,end:number)=>PromiseLike<{data:unknown[]|null;error:BackendError|null}>;
async function readPages<T>(operation:string, query:PageRequest):Promise<T[]> {
  const rows:T[] = [];
  // Stay below PostgREST's default row cap, including on exports and high-volume days.
  const chunk=500;
  for(let start=0;;start+=chunk){
    const result=await query(start,start+chunk-1);
    const page=checked(result.data,result.error,operation) as T[];
    rows.push(...page);
    if(page.length<chunk) return rows;
  }
}

const directory = cache(async (businessId:string) => {
  const db=await serverClient();
  const members=await readPages<{user_id:string;role:Role;active:boolean;created_at:string}>("read_members", (a,b)=> db.from("business_memberships").select("user_id,role,active,created_at").eq("business_id",businessId).order("user_id").range(a,b));
  const people:Person[]=[];
  for(let i=0;i<members.length;i+=100){
    const result=await db.from("profiles").select("id,email,full_name,phone,email_verified").in("id",members.slice(i,i+100).map(m=>m.user_id));
    people.push(...checked(result.data,result.error,"read_people") as Person[]);
  }
  return {members,people};
});

export const loadCategories = cache(async (businessId:string) => {
  const db = await serverClient();
  return readPages<Ledger["categories"][number]>("read_categories", (a,b) =>
    db.from("expense_categories").select("id,name,color,active").eq("business_id",businessId).order("name").order("id").range(a,b));
});

export const loadTransactionPage = async (from:string, to:string, filters:SheetFilters, page:number): Promise<TransactionPage> => {
  validateRange(from,to);
  const [{business}, db] = await Promise.all([requireContext(),serverClient()]);
  const result = await db.rpc("tracker_transaction_page", {
    p_business:business.id, p_from:from, p_to:to, p_kind:filters.kind, p_category:filters.category,
    p_status:filters.status, p_query:filters.q, p_sort:filters.sort, p_page:page,
  });
  if(result.error?.code==="PGRST202") {
    incident("read_transaction_page",result.error.code);
    throw new Error("DATA_SHEET_RPC_MISSING");
  }
  return checked(result.data,result.error,"read_transaction_page") as TransactionPage;
};

const ledgerSources = {
  dashboard: ["sales","expenses","ledger","reconciliations","closings","categories"],
  sales: ["sales","expenses","ledger","reconciliations","closings"],
  expenses: ["expenses","closings","categories"],
  salesReport: ["sales"], expenseReport: ["expenses","categories"], surplusReport: ["sales","expenses"],
  reconciliation: ["sales","expenses","ledger","reconciliations"],
  salesDetail: ["sales","people"], expenseDetail: ["expenses","categories","people"],
  combinedDetail: ["sales","expenses","categories","people"],
  reconciliationDetail: ["sales","expenses","ledger","reconciliations","categories","people"],
} as const satisfies Record<string,readonly (keyof Ledger)[]>;

export type LedgerScope = keyof typeof ledgerSources;
export const loadLedger = cache(async (from:string,to:string,scope:LedgerScope):Promise<Ledger> => {
  validateRange(from,to);
  const [{business},db]=await Promise.all([requireContext(),serverClient()]);
  const sources:readonly (keyof Ledger)[] = ledgerSources[scope];
  const readRange = <K extends keyof Ledger>(key:K, table:string, columns:string):Promise<Ledger[K][number][]> =>
    !sources.includes(key) ? Promise.resolve([]) : readPages(table,(a,b)=>{
      const query = db.from(table).select(columns).eq("business_id",business.id).gte("business_date",from).lte("business_date",to);
      if (key==="expenses") query.is("voided_at",null);
      return query.order("business_date").order("id").range(a,b);
    });
  const entry = "id,business_date,recorded_by,created_at";
  const [sales,expenses,ledger,reconciliations,closings,categories,people]=await Promise.all([
    readRange("sales","daily_sales",entry+",updated_at,version,cash_collected,upi_collected,opening_float,sales_cash_expenses,notes"),
    readRange("expenses","expenses",entry+",updated_at,version,category_id,amount,payment_method,payment_status,vendor_name,quantity,unit,notes,receipt_path,voided_at"),
    readRange("ledger","petty_cash_ledger",entry+",transaction_type,amount,notes"),
    readRange("reconciliations","cash_reconciliations",entry+",actual_amount,updated_at"),
    readRange("closings","daily_closings","id,business_date,status,locked_by,locked_at,reopened_by,reopen_reason,reopened_at"),
    sources.includes("categories") ? loadCategories(business.id) : [],
    sources.includes("people") ? directory(business.id).then(d=>d.people) : [],
  ]);
  return {sales,expenses,ledger,reconciliations,closings,categories,people};
});

export const loadStaff=cache(async ():Promise<StaffData> => {
  const {business,role}=await requireContext();
  if(role!=="owner") redirect("/dashboard");
  const db=await serverClient();
  const [{members,people},audit]=await Promise.all([
    directory(business.id),
    db.from("audit_logs").select("id,entity_type,action,actor_id,created_at,reason").eq("business_id",business.id).order("created_at",{ascending:false}).limit(100),
  ]);
  const profiles=new Map(people.map(person=>[person.id,person]));
  const team:Member[]=members.map(member=>{
    const person=profiles.get(member.user_id);
    return {...member,email:person?.email??"",full_name:person?.full_name??"Former staff",
      phone:person?.phone??null,email_verified:person?.email_verified??false};
  });
  return {members:team,audit:checked(audit.data,audit.error,"read_audit") as StaffData["audit"]};
});
