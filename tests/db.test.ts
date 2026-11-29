import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// PostgreSQL executes the production migration and policies. Only the
// platform-owned Auth/Storage schema and JWT subject are provided here.
// This has no network client or connection to production data.
const db = new PGlite();
const business = randomUUID();
const otherBusiness = randomUUID();
const users = Object.fromEntries(["owner", "manager", "staff", "viewer", "outsider"].map(role => [role, randomUUID()]));
let category: string;

async function assume(role: string, passwordAgeSeconds = 0, method = "password") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [users[role] ?? ""]);
  const amr = [{method,timestamp:Math.floor(Date.now()/1000)-passwordAgeSeconds}];
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({sub:users[role],amr})]);
  await db.exec(role === "anonymous" ? "set role anon" : "set role authenticated");
}

async function write(action: string, data: object, request = randomUUID(), tenant = business) {
  const { rows } = await db.query<{result: {id: string}}>("select public.tracker_write($1,$2,$3,$4) result",
    [tenant, action, JSON.stringify(data), request]);
  return rows[0].result;
}
function expense(day: string, amount: string, status = "paid", method = "cash") {
  return { business_date: day, category_id: category, amount, payment_method: method, payment_status: status };
}

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
    create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz,invited_at timestamptz,
      deleted_at timestamptz,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
  `);
  const dir = join(process.cwd(), "supabase", "migrations");
  for (const name of readdirSync(dir).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, name), "utf8"));
  }
  for (const [role, id] of Object.entries(users)) {
    await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
      ($1,$2,now(),'{"staff_provisioned":true}')`, [id, role + "@example.test"]);
  }
  await db.query("select tracker_private.bootstrap_business($1,$2)", [business, users.owner]);
  await db.query("select tracker_private.bootstrap_business($1,$2)", [otherBusiness, users.outsider]);
  await assume("owner");
  for (const role of ["manager", "staff", "viewer"]) {
    await write("member", { user_id: users[role], role, active: true });
  }
  category = (await db.query<{id: string}>("select id from public.expense_categories order by name limit 1")).rows[0].id;
});
afterAll(() => db.close());

describe("database membership and provisioning", () => {
  it("requires fresh password verification for sensitive owner operations", async () => {
    const creation = () => db.query("select public.tracker_staff_creation_allowed($1)", [business]);
    for (const [age, method] of [[901, "password"], [0, "token_refresh"], [0, "otp"]] as const) {
      await assume("owner", age, method);
      await expect(creation()).rejects.toThrow(/Confirm your password/);
      await expect(write("member", {user_id:users.staff, role:"staff", active:true})).rejects.toThrow(/Confirm your password/);
      await expect(write("reopen", {business_date:"2026-06-12",reason:"Recount"})).rejects.toThrow(/Confirm your password/);
      await write("preferences", {reminders_enabled:true,notifications_enabled:true});
    }
    await assume("owner", 60);
    await write("member", {user_id: users.staff, role:"staff", active:true});
  });
  it("rejects public signup, including user-editable metadata, and syncs verified provisioned profiles", async () => {
    await db.exec("reset role");
    await expect(db.query(`insert into auth.users(id,email,raw_user_meta_data)
      values ($1,'public@example.test','{"staff_provisioned":true}')`, [randomUUID()])).rejects.toThrow(/provisioned by an administrator/);
    const provisioned = randomUUID();
    await db.query(`insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data)
      values($1,'provisioned@example.test','{"full_name":"Test Staff","phone":"+919876543210"}',
        '{"staff_provisioned":true,"must_change_password":true}')`,[provisioned]);
    expect((await db.query(`select full_name,phone,email_verified,must_change_password
      from public.profiles where id=$1`,[provisioned])).rows).toEqual([{
      full_name:"Test Staff",phone:"+919876543210",email_verified:false,must_change_password:true,
    }]);
    await db.query("update auth.users set email_confirmed_at=now() where id=$1",[provisioned]);
    expect((await db.query("select email_verified from public.profiles where id=$1",[provisioned])).rows)
      .toEqual([{email_verified:true}]);
    await db.query(`update auth.users set raw_app_meta_data='{"staff_provisioned":true,"must_change_password":false}' where id=$1`,[provisioned]);
    expect((await db.query("select must_change_password from public.profiles where id=$1",[provisioned])).rows)
      .toEqual([{must_change_password:false}]);
  });
  it("limits tenants on direct reads, private helpers, public RPCs and raw writes", async () => {
    await assume("outsider");
    expect((await db.query("select id from public.expense_categories where business_id=$1", [business])).rows).toHaveLength(0);
    expect((await db.query("select id from public.profiles where id=$1", [users.owner])).rows).toHaveLength(0);
    await expect(write("categories", {})).rejects.toThrow(/Business access/);
    await assume("viewer");
    expect((await db.query("select id from public.businesses")).rows).toEqual([{ id: business }]);
    await expect(write("expense", expense("2026-06-02", "100"))).rejects.toThrow(/Read-only/);
    await assume("staff");
    await expect(db.query("update public.business_memberships set role='owner' where user_id=$1", [users.staff])).rejects.toThrow(/permission/);
    await expect(write("member", {user_id: users.staff, role: "owner", active: true})).rejects.toThrow(/Owner/);
    await expect(db.query("select tracker_private.bootstrap_business($1,$2)", [randomUUID(), users.staff])).rejects.toThrow(/permission/);
    await expect(db.query("select tracker_private.save_settings($1,'member','{}','owner')", [business])).rejects.toThrow(/permission/);
    expect((await db.query("select * from public.audit_logs")).rows).toHaveLength(0);
    await assume("anonymous");
    await expect(db.query("select id from public.daily_sales")).rejects.toThrow(/permission/);
    await expect(write("sales", {})).rejects.toThrow(/permission/);
  });
  it("enforces owner-only staff provisioning, rate limits and immediate deactivation", async () => {
    await assume("owner");
    const creation = () => db.query<{allowed: boolean}>("select public.tracker_staff_creation_allowed($1) allowed",[business]);
    for (let index = 0; index < 10; index++) expect((await creation()).rows[0].allowed).toBe(true);
    expect((await creation()).rows[0].allowed).toBe(false);
    await expect(write("member_email", {email: "missing@example.test", role: "staff"})).rejects.toThrow(/no longer supported/);
    await expect(write("member", {user_id: users.owner, role: "manager", active: false})).rejects.toThrow(/Ownership/);
    await write("member", {user_id: users.viewer, role: "viewer", active: false});
    await assume("viewer");
    expect((await db.query("select id from public.businesses")).rows).toHaveLength(0);
    await expect(creation()).rejects.toThrow(/Owner/);
    await assume("owner");
    await write("member", {user_id: users.viewer, role: "viewer", active: true});
  });
  it("links only administrator-provisioned accounts that do not already have a membership", async () => {
    const newStaff = randomUUID();
    await db.exec("reset role");
    await db.query(`insert into auth.users(id,email,raw_app_meta_data)
      values($1,'new-staff@example.test','{"staff_provisioned":true}')`,[newStaff]);
    await assume("owner");
    const membership = await write("member",{user_id:newStaff,role:"viewer",active:true});
    expect((await db.query("select role,active from public.business_memberships where id=$1",[membership.id])).rows)
      .toEqual([{role:"viewer",active:true}]);

    const unprovisioned = randomUUID();
    await db.exec("reset role");
    await db.query("insert into auth.users(id,email,invited_at) values($1,'unprovisioned@example.test',now())",[unprovisioned]);
    await assume("owner");
    await expect(write("member",{user_id:unprovisioned,role:"staff",active:true}))
      .rejects.toThrow(/not provisioned by the administrator/);
    await expect(write("member",{user_id:newStaff,role:"owner",active:true}))
      .rejects.toThrow(/Ownership/);
  });
});

describe("financial writes", () => {
  it("moves a staff expense to the corrected trading day while retaining its ID and inactive category", async () => {
    const oldDay = "2026-10-31", newDay = "2026-11-01";
    await assume("owner");
    const custom = await write("category", {name:"Cooking oil",color:"#EF402B",active:true});
    await assume("staff");
    const input = {...expense(oldDay,"90.75","due","bank_transfer"),category_id:custom.id};
    const record = await write("expense",input);
    await assume("owner");
    await write("category",{id:custom.id,name:"Cooking oil",color:"#EF402B",active:false});
    await assume("staff");
    const correction = {...input,id:record.id,business_date:newDay,payment_status:"paid",version:1,reason:"Checked supplier invoice"};
    const key = randomUUID();
    await write("expense",correction,key);
    expect(await write("expense",correction,key)).toEqual(record);
    const stored = await db.query("select business_date::text,amount::text,payment_method,payment_status,version,recorded_by from public.expenses where id=$1",[record.id]);
    expect(stored.rows).toEqual([{business_date:newDay,amount:"90.75",payment_method:"bank_transfer",payment_status:"paid",version:2,recorded_by:users.staff}]);
    expect((await db.query("select id from public.expenses where business_date=$1",[oldDay])).rows).toHaveLength(0);
    await expect(write("expense",input)).rejects.toThrow(/category/);
  });
  it("persists exact collections, expenses, cash adjustments and count in one business day", async () => {
    const day = "2026-06-10";
    await assume("staff");
    await write("expense", expense(day,"600"));
    await write("expense", expense(day,"450"));
    await write("expense", expense(day,"200","paid","upi"));
    const sales = {business_date: day, cash_collected:"3000",upi_collected:"1250",opening_float:"500",sales_cash_expenses:"0",actual_amount:"2450"};
    await write("sales", sales);
    expect((await db.query(`select coalesce(sum(amount),0)::text cash_paid from public.expenses
      where business_id=$1 and business_date=$2 and payment_method='cash' and payment_status='paid' and voided_at is null`,
      [business,day])).rows).toEqual([{cash_paid:"1050.00"}]);
    expect((await db.query(`select (cash_collected+upi_collected)::text sales,
      (cash_collected+upi_collected-(select sum(amount) from public.expenses where business_date=$1))::text surplus
      from public.daily_sales where business_date=$1`, [day])).rows[0]).toEqual({sales:"4250.00",surplus:"3000.00"});
    expect((await db.query("select expected_amount::text, variance::text from public.cash_reconciliations where business_date=$1", [day])).rows[0])
      .toEqual({expected_amount:"2450.00",variance:"0.00"});
    await write("adjustment", { business_date:day,transaction_type:"cash_out",amount:"100.25",notes:"Till withdrawal" });
    await write("sales", {...sales,actual_amount:"2350",version:1,reason:"Fresh count after withdrawal"});
    expect((await db.query("select expected_amount::text, variance::text from public.cash_reconciliations where business_date=$1", [day])).rows[0])
      .toEqual({expected_amount:"2349.75",variance:"0.25"});
    await expect(write("sales", {...sales,version:2})).rejects.toThrow(/reason/);
    await expect(write("sales", {...sales,version:1,reason:"Stale count"})).rejects.toThrow(/changed/);
    await expect(write("sales", {...sales,cash_collected:"1.123",version:2,reason:"Test"})).rejects.toThrow(/decimal/);
    await expect(write("sales", {...sales,actual_amount:"-1",version:2,reason:"Test"})).rejects.toThrow(/non-negative/);
    expect((await db.query("select version from public.daily_sales where business_date=$1", [day])).rows[0]).toEqual({version:2});
  });
  it("stores Sales Cash Expenses separately and preserves the actual cash count", async () => {
    const day="2026-06-20";
    await assume("staff");
    await write("expense",expense(day,"1200"));
    const sales={business_date:day,cash_collected:"4700",upi_collected:"1160",opening_float:"0",
      sales_cash_expenses:"700",actual_amount:"2800"};
    const request=randomUUID(),sale=await write("sales",sales,request);
    expect(await write("sales",sales,request)).toEqual(sale);
    expect((await db.query(`select cash_collected::text,upi_collected::text,sales_cash_expenses::text
      from public.daily_sales where business_id=$1 and business_date=$2`,[business,day])).rows)
      .toEqual([{cash_collected:"4700.00",upi_collected:"1160.00",sales_cash_expenses:"700.00"}]);
    expect((await db.query(`select actual_amount::text,expected_amount::text,variance::text
      from public.cash_reconciliations where business_id=$1 and business_date=$2`,[business,day])).rows)
      .toEqual([{actual_amount:"2800.00",expected_amount:"2800.00",variance:"0.00"}]);
    expect((await db.query("select sum(amount)::text amount,count(*)::int count from public.expenses where business_id=$1 and business_date=$2 and voided_at is null",[business,day])).rows)
      .toEqual([{amount:"1200.00",count:1}]);
    expect((await db.query("select count(*)::int count from public.daily_sales where business_id=$1 and business_date=$2",[business,day])).rows)
      .toEqual([{count:1}]);
    const transactionPage=(await db.query<{page:{count:number;total:number;rows:{category:string;category_id:string;amount:number;method:string}[]}}>(
      "select public.tracker_transaction_page($1,$2,$2,'sales',null,null,'','date-desc',1) page",[business,day])).rows[0].page;
    expect(transactionPage).toMatchObject({
      count:3,
      total:6560,
      rows:[
        {category:"Cash",category_id:"cash",amount:4700,method:"cash"},
        {category:"Sales Cash Expenses",category_id:"sales_cash_expenses",amount:700,method:"cash"},
        {category:"UPI",category_id:"upi",amount:1160,method:"upi"},
      ],
    });
    await assume("owner");
    await write("lock",{business_date:day});
    await assume("staff");
    await expect(write("sales",{...sales,sales_cash_expenses:"701",version:1,reason:"Correct daily cash expense"}))
      .rejects.toThrow(/locked/);
  });
  it("handles a retried request exactly once, corrects payment status and audits soft voids", async () => {
    const day = "2026-06-11";
    const pending = expense(day,"59.95","pending");
    const request = randomUUID();
    await assume("staff");
    const {id} = await write("expense", pending, request);
    expect((await write("expense", pending, request)).id).toBe(id);
    await expect(write("expense",{...pending,amount:"60"},request)).rejects.toThrow(/already used/);
    await write("expense",{...pending,id,payment_status:"paid",version:1,reason:"Invoice settled"});
    expect((await db.query("select amount::text, payment_status,version from public.expenses where business_date=$1",[day])).rows)
      .toEqual([{amount:"59.95",payment_status:"paid",version:2}]);
    const voidData = {id,business_date:day,version:2,reason:"Wrong invoice"};
    await expect(write("void_expense",voidData)).rejects.toThrow(/manager/);
    await assume("manager");
    await write("void_expense",voidData);
    expect((await db.query("select id from public.expenses where id=$1 and voided_at is null",[id])).rows).toHaveLength(0);
    await assume("owner");
    expect((await db.query(`select actor_id,reason,before_data->>'version' previous_version,after_data->>'version' next_version
      from public.audit_logs where action='void_expense' and entity_id=$1`,[id])).rows)
      .toEqual([{actor_id:users.manager,reason:"Wrong invoice",previous_version:"2",next_version:"3"}]);
    await assume("outsider");
    expect((await db.query("select id from public.expenses where id=$1",[id])).rows).toHaveLength(0);
  });
  it("guards the source and destination of dated edits and permits an audited owner reopening", async () => {
    const day="2026-06-12";
    const next="2026-06-13";
    await assume("staff");
    const {id}=await write("expense",expense(day,"10"));
    await expect(write("lock",{business_date:day})).rejects.toThrow(/manager/);
    await assume("manager");
    await write("lock",{business_date:day});
    await expect(write("reopen",{business_date:day,reason:"Recount"})).rejects.toThrow(/owner/);
    await assume("staff");
    await expect(write("expense",expense(day,"20"))).rejects.toThrow(/locked/);
    await expect(write("expense",{...expense(next,"10"),id,version:1,reason:"Change date"})).rejects.toThrow(/locked/);
    await assume("owner");
    await expect(write("reopen",{business_date:day})).rejects.toThrow(/reason/);
    await write("reopen",{business_date:day,reason:"Verified receipt date"});
    await write("lock",{business_date:next});
    await expect(write("expense",{...expense(next,"10"),id,version:1,reason:"Change date"})).rejects.toThrow(/locked/);
    await write("expense",{...expense(day,"11"),id,version:1,reason:"Recount"});
    expect((await db.query("select reason,actor_id from public.audit_logs where action='reopen' and after_data->>'business_date'=$1",[day])).rows)
      .toEqual([{reason:"Verified receipt date",actor_id:users.owner}]);
  });
  it("prevents cross-tenant receipts, restricts private objects to linked expenses and checks category membership", async () => {
    const day="2026-06-14";
    const file = business + "/" + users.staff + "/" + randomUUID() + ".jpg";
    const upload=(path:string)=>db.query("insert into storage.objects(bucket_id,name) values('receipts',$1)",[path]);
    for(const role of ["viewer","outsider"]) {
      await assume(role);
      await expect(upload(business+"/"+users[role]+"/"+randomUUID()+".pdf")).rejects.toThrow(/row-level security/);
    }
    await assume("staff");
    await upload(file);
    await assume("outsider");
    const foreignCategory=(await db.query<{id:string}>("select id from public.expense_categories limit 1")).rows[0].id;
    await assume("staff");
    await expect(write("expense",{...expense(day,"4"),category_id:foreignCategory})).rejects.toThrow(/category/);
    await expect(write("expense",{...expense(day,"4"),receipt_path:otherBusiness+"/invalid"})).rejects.toThrow(/receipt/);
    expect((await db.query("select name from storage.objects")).rows).toHaveLength(0);
    await write("expense",{...expense(day,"4"),receipt_path:file});
    expect((await db.query("select name from storage.objects")).rows).toEqual([{name:file}]);
    expect((await db.query("update storage.objects set name=name where name=$1 returning name",[file])).rows).toHaveLength(0);
    expect((await db.query("delete from storage.objects where name=$1 returning name",[file])).rows).toHaveLength(0);
    await assume("viewer");
    expect((await db.query("select name from storage.objects")).rows).toEqual([{name:file}]);
    await assume("outsider");
    expect((await db.query("select name from storage.objects")).rows).toHaveLength(0);
  });
});
