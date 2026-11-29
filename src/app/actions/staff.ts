"use server";
import { revalidatePath } from "next/cache";
import { appOrigin } from "@/lib/config";
import { sessionContext } from "@/lib/data";
import { incident } from "@/lib/monitor";
import { adminClient, serverClient, verificationClient } from "@/lib/supabase";
import { requestIdSchema, staffAccountSchema } from "@/lib/validation";
import type { ActionResult } from "@/lib/types";

const expired={ok:false,error:"Your session or staff access has expired. Sign in again."};
const forbidden={ok:false,error:"Only the owner can manage staff accounts."};
const missingSecret={ok:false,error:"Staff setup is unavailable: the server-only SUPABASE_SECRET_KEY is missing. Configure it in the server environment and restart or redeploy; never expose it with a NEXT_PUBLIC_ prefix."};

function databaseError(error:{code?:string;message?:string}):ActionResult {
  if(error.code==="P0401")return {ok:false,reauthenticate:true,error:"Confirm your password, then retry this change."};
  if(error.code==="23505")return {ok:false,error:"This account already has access to the business."};
  if(error.code==="42501"||error.code==="P0001") {
    if(error.message && error.message.length<160 && !error.message.includes("\n"))return {ok:false,error:error.message};
  }
  return {ok:false,error:"Staff access could not be saved. Reference "+incident("create_staff_membership",error.code)};
}

async function removeNewAccount(userId:string) {
  const admin=adminClient();
  const profile=await admin.from("profiles").delete().eq("id",userId);
  if(profile.error) {
    incident("cleanup_staff_profile",profile.error.code);
    return false;
  }
  const account=await admin.auth.admin.deleteUser(userId);
  if(account.error) {
    incident("cleanup_staff_account",account.error.code);
    return false;
  }
  return true;
}

export async function createStaff(input:unknown,requestId:string):Promise<ActionResult & {verificationSent?:boolean}> {
  const parsed=staffAccountSchema.safeParse(input);
  if(!parsed.success)return {ok:false,error:parsed.error.issues[0]?.message??"Review the staff account details."};
  if(!requestIdSchema.safeParse(requestId).success)return {ok:false,error:"Refresh the form and try again."};

  try {
    const {context}=await sessionContext();
    if(!context)return expired;
    if(context.role!=="owner")return forbidden;

    const admin=adminClient();
    const db=await serverClient();
    const reserve=await db.rpc("tracker_staff_creation_allowed",{p_business_id:context.business.id});
    if(reserve.error)return databaseError(reserve.error);
    if(!reserve.data)return {ok:false,error:"The staff account creation limit has been reached. Try again in 15 minutes."};

    const {full_name,phone,email,role,password}=parsed.data;
    const created=await admin.auth.admin.createUser({
      email,password,email_confirm:false,
      app_metadata:{staff_provisioned:true,must_change_password:true},
      user_metadata:{full_name,phone},
    });
    if(created.error) {
      if(["email_exists","user_already_exists"].includes(created.error.code??""))
        return {ok:false,error:"An account already uses this email address. Use a unique staff email."};
      if(created.error.status===429)return {ok:false,error:"Account creation is rate limited. Try again later."};
      return {ok:false,error:"The Auth account could not be created. Reference "+incident("create_staff_auth",created.error.code)};
    }
    if(!created.data.user)return {ok:false,error:"Supabase did not return the new account. No staff access was assigned."};

    const linked=await db.rpc("tracker_write",{
      p_business_id:context.business.id,
      p_action:"member",
      p_data:{user_id:created.data.user.id,role,active:true},
      p_request_id:requestId,
    });
    if(linked.error) {
      if(!await removeNewAccount(created.data.user.id)) {
        return {ok:false,error:"The Auth account was created but could not be assigned or removed. Contact the owner before retrying."};
      }
      return databaseError(linked.error);
    }

    let verificationSent=false;
    try {
      const {error}=await verificationClient().auth.resend({
        type:"signup",
        email,
        options:{emailRedirectTo:appOrigin()+"/auth/confirm?purpose=staff-setup"},
      });
      if(error)incident("send_staff_verification",error.code);
      else verificationSent=true;
    } catch {incident("send_staff_verification");}

    revalidatePath("/","layout");
    return {ok:true,id:created.data.user.id,verificationSent};
  } catch(error) {
    if(error instanceof Error && error.message.includes("server-only Supabase secret"))return missingSecret;
    incident("create_staff");
    return {ok:false,error:"The staff account could not be created. Check the connection and try again."};
  }
}

export async function resendStaffVerification(userId:string):Promise<ActionResult> {
  if(!requestIdSchema.safeParse(userId).success)return {ok:false,error:"Invalid staff account."};
  try {
    const {context}=await sessionContext();
    if(!context)return expired;
    if(context.role!=="owner")return forbidden;
    const db=await serverClient();
    const [membership,profile]=await Promise.all([
      db.from("business_memberships").select("role,active").eq("business_id",context.business.id).eq("user_id",userId).maybeSingle(),
      db.from("profiles").select("email,email_verified").eq("id",userId).maybeSingle(),
    ]);
    if(membership.error||profile.error) {
      const error=membership.error||profile.error;
      return {ok:false,error:"Staff verification status could not be checked. Reference "+incident("read_staff_verification",error?.code)};
    }
    if(!membership.data||membership.data.role==="owner")return {ok:false,error:"This staff account is not part of your business."};
    if(!membership.data.active)return {ok:false,error:"Reactivate this staff member before resending verification."};
    if(!profile.data)return {ok:false,error:"The staff profile is unavailable."};
    if(profile.data.email_verified)return {ok:false,error:"This email address is already verified."};

    const {error}=await verificationClient().auth.resend({
      type:"signup",
      email:profile.data.email,
      options:{emailRedirectTo:appOrigin()+"/auth/confirm?purpose=staff-setup"},
    });
    if(error) {
      if(error.status===429)return {ok:false,error:"Verification email is rate limited. Try again later."};
      return {ok:false,error:"Verification email could not be sent. Reference "+incident("resend_staff_verification",error.code)};
    }
    return {ok:true};
  } catch {
    incident("resend_staff_verification");
    return {ok:false,error:"Verification email could not be sent. Check the connection and try again."};
  }
}
