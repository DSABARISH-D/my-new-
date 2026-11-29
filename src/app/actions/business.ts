"use server";
import { revalidatePath } from "next/cache";
import { sessionContext } from "@/lib/data";
import { incident } from "@/lib/monitor";
import { receiptType, MAX_RECEIPT_BYTES } from "@/lib/receipts";
import { serverClient } from "@/lib/supabase";
import { dateSchema, schemas, requestIdSchema, type ActionKind } from "@/lib/validation";
import type { ActionResult, Role } from "@/lib/types";

const permitted:Record<ActionKind,Role[]>={
  sales:["owner","manager","staff"],expense:["owner","manager","staff"],adjustment:["owner","manager","staff"],
  void_expense:["owner","manager"],lock:["owner","manager"],reopen:["owner"],business:["owner"],category:["owner"],
  member:["owner"],preferences:["owner","manager","staff","viewer"],
};
const expired={ok:false,error:"Your session or staff access has expired. Sign in again."};
const forbidden={ok:false,error:"Your role does not have permission for this action."};

type DbError={code?:string;message:string};
function writeError(error:DbError):ActionResult {
  const code=error.code;
  if(code==="P0401") return {ok:false,reauthenticate:true,error:"Confirm your password, then retry this change."};
  if(code==="P0001" || code==="40001" || code==="42501" || code==="55000") {
    // Only messages intentionally raised by the migration are displayed to the signed-in actor.
    if(error.message.length<200 && !error.message.includes("\n")) return {ok:false,error:error.message};
  }
  if(code==="23505") return {ok:false,error:"This record already exists. Refresh and check the latest entry."};
  if(code==="23514" || code==="22P02" || code==="22003" || code==="22023") return {ok:false,error:"One or more values are invalid. Review the entry before saving."};
  return {ok:false,error:"The change could not be confirmed. Retry using the same entry. Reference "+incident("save_record",code)};
}

export async function mutate(kind:ActionKind, input:unknown, requestId:string):Promise<ActionResult> {
  try {
    if(!Object.hasOwn(schemas,kind) || !requestIdSchema.safeParse(requestId).success) return {ok:false,error:"Invalid save request. Refresh the form and try again."};
    const {context}=await sessionContext();
    if(!context) return expired;
    if(!permitted[kind].includes(context.role)) return forbidden;
    const parsed=schemas[kind].safeParse(input);
    if(!parsed.success) return {ok:false,error:parsed.error.issues[0]?.message || "Check the entry values."};
    const db=await serverClient();
    const {data,error}=await db.rpc("tracker_write",{
      p_business_id:context.business.id,p_action:kind,p_data:parsed.data,p_request_id:requestId,
    });
    const result:ActionResult=error ? writeError(error) : {ok:true,id:data?.id};
    if(result.ok) revalidatePath("/","layout");
    return result;
  } catch {return {ok:false,error:"The change could not be confirmed. Reconnect and retry the same entry. Reference "+incident("write_action")};}
}

export async function uploadReceipt(form:FormData):Promise<ActionResult> {
  try {
    const {context}=await sessionContext();
    if(!context) return expired;
    if(!permitted.expense.includes(context.role)) return forbidden;
    const date=dateSchema.safeParse(form.get("date"));
    if(!date.success) return {ok:false,error:"Choose the expense date before attaching a receipt."};
    const file=form.get("file");
    if(!(file instanceof File) || file.size<8 || file.size>MAX_RECEIPT_BYTES) return {ok:false,error:"Choose a JPG, PNG, WebP or PDF receipt up to 3 MiB."};
    const bytes=new Uint8Array(await file.arrayBuffer());
    const detected=receiptType(bytes);
    if(!detected || (file.type && file.type!==detected.mime)) return {ok:false,error:"The receipt content does not match a supported file type."};
    const db=await serverClient();
    const closing=await db.from("daily_closings").select("status").eq("business_id",context.business.id).eq("business_date",date.data).maybeSingle();
    if(closing.error) return writeError(closing.error);
    if(closing.data?.status==="locked") return {ok:false,error:"This business day is locked."};
    const path=[context.business.id,context.user.id,crypto.randomUUID()+"."+detected.ext].join("/");
    const upload=await db.storage.from("receipts").upload(path,bytes,{upsert:false,contentType:detected.mime,cacheControl:"0"});
    if(upload.error) return {ok:false,error:"Receipt upload failed. Please try again. Reference "+incident("upload_receipt")};
    return {ok:true,path};
  } catch {return {ok:false,error:"The receipt could not be uploaded. Reference "+incident("upload_receipt")};}
}
