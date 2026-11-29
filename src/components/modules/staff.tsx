"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil, UserPlus, UsersRound, ShieldCheck, MailCheck, UserRoundX } from "lucide-react";
import { createStaff, resendStaffVerification } from "@/app/actions/staff";
import { titleCase,type Context,type Staff } from "./model";
import { Dialog,Empty,Field,Heading,Panel,SaveButton,Status,useWrite,useDirtyGuard } from "./shared";
type Member=Staff["members"][number];
type StaffDialog="create"|Member|null;

export function StaffPage({ctx,staff}:{ctx:Context;staff:Staff}) {
  const router=useRouter();
  const [dialog,setDialog]=useState<StaffDialog>(null);
  const [dirty,setDirty]=useState(false);
  const [search,setSearch]=useState("");
  const [resending,setResending]=useState("");
  const [creating,setCreating]=useState(false);
  const [memberPage,setMemberPage]=useState(1);
  const [auditPage,setAuditPage]=useState(1);
  const createBusy=useRef(false);
  const requestId=useRef("");
  const update=useWrite();
  useDirtyGuard(dirty);

  const close=()=> {
    if(!creating&&!update.pending&&(!dirty||window.confirm("Discard these staff changes?"))) {
      setDialog(null);
      setDirty(false);
    }
  };
  const show=(value:"create"|Member)=> {
    setDialog(value);
    setDirty(false);
    update.setFeedback(null);
    if(value==="create")requestId.current=crypto.randomUUID();
  };
  const filtered=staff.members.filter(member=>
    (member.full_name+" "+member.phone+" "+member.email+" "+member.role)
      .toLowerCase().includes(search.toLowerCase()));
  const maxPage=Math.max(1,Math.ceil(filtered.length/15));
  const page=Math.min(maxPage,memberPage);
  const auditMax=Math.max(1,Math.ceil(staff.audit.length/15));
  const auditCurrent=Math.min(auditMax,auditPage);
  const names=new Map(staff.members.map(member=>[member.user_id,member.full_name||member.email]));

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!dialog)return;
    const form=event.currentTarget;
    const fields=Object.fromEntries(new FormData(form));
    if(dialog==="create") {
      if(createBusy.current)return;
      createBusy.current=true;
      setCreating(true);
      update.setFeedback(null);
      try {
        const result=await createStaff(fields,requestId.current);
        if(!result.ok) {
          update.setFeedback({ok:false,message:result.error??"The staff account could not be created.",reauthenticate:result.reauthenticate});
          return;
        }
        update.setFeedback({
          ok:true,
          message:result.verificationSent
            ?"Staff account created. A separate email verification link was sent; the initial password must be changed after verification."
            :"Staff account created but verification email could not be sent. The account remains unverified; use Resend verification.",
        });
        setDialog(null);
        setDirty(false);
        router.refresh();
      } catch {
        update.setFeedback({ok:false,message:"The staff account could not be created. Check the connection and try again."});
      } finally {
        createBusy.current=false;
        setCreating(false);
      }
      return;
    }

    const result=await update.save("member",{
      user_id:dialog.user_id,
      role:String(fields.role),
      active:dialog.active,
    },"Staff role updated.");
    if(result) {
      setDialog(null);
      setDirty(false);
    }
  }

  async function changeStatus(member:Member,active:boolean) {
    const name=member.full_name||member.email;
    const action=active?"reactivate":"deactivate";
    if(!window.confirm(`${action[0].toUpperCase()+action.slice(1)} access for ${name}?`))return;
    await update.save("member",{user_id:member.user_id,role:member.role,active},
      active?"Staff access reactivated.":"Staff access deactivated.");
  }

  async function resendVerification(userId:string) {
    if(resending)return;
    setResending(userId);
    update.setFeedback(null);
    try {
      const result=await resendStaffVerification(userId);
      update.setFeedback(result.ok
        ?{ok:true,message:"Email verification link sent. This is not an invitation."}
        :{ok:false,message:result.error??"Verification email could not be sent."});
    } catch {
      update.setFeedback({ok:false,message:"Verification email could not be sent. Check the connection and try again."});
    } finally {
      setResending("");
    }
  }

  return <main className="mod">
    <Heading title="Staff management" description="Create accounts directly, manage roles and review recent activity.">
      <button className="mod-btn primary" type="button" onClick={()=>show("create")}><UserPlus size={16}/> Add Staff</button>
    </Heading>
    <Status value={dialog?null:update.feedback}/>
    <Panel title="Team members" aside={<UsersRound size={19}/>}>
      <div className="mod-filter"><Field label="Find staff"><input type="search" placeholder="Name, phone, email or role" value={search} onChange={event=>{setSearch(event.target.value);setMemberPage(1);}}/></Field></div>
      {!filtered.length?<Empty title="No matching team members"/>:
        <div className="mod-scroll"><table><thead><tr>
          <th>Staff name</th><th>Phone</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th>
        </tr></thead><tbody>{filtered.slice((page-1)*15,page*15).map(member=><tr key={member.user_id}>
          <td><strong>{member.full_name||member.email}</strong>{member.user_id===ctx.user.id?" (you)":""}</td>
          <td>{member.phone||"—"}</td>
          <td>{member.email}</td>
          <td>{titleCase(member.role)}</td>
          <td><div className="mod-tools">
            <span className={"mod-badge "+(member.active?"green":"neutral")}>{member.active?"Active":"Inactive"}</span>
            {!member.email_verified&&<span className="mod-badge amber">Email unverified</span>}
          </div></td>
          <td>{new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeZone:ctx.business.timezone}).format(new Date(member.created_at))}</td>
          <td><div className="mod-tools">
            {member.role==="owner"
              ?<span className="mod-meta"><ShieldCheck size={15}/> Owner</span>
              :<><button className="mod-icon" aria-label={"Edit role for "+(member.full_name||member.email)} onClick={()=>show(member)}><Pencil size={15}/></button>
                <button className="mod-icon" aria-label={(member.active?"Deactivate ":"Reactivate ")+(member.full_name||member.email)} onClick={()=>void changeStatus(member,!member.active)}>
                  <UserRoundX size={15}/>
                </button>
                {member.active&&!member.email_verified&&<button className="mod-icon" aria-label={"Resend verification to "+member.email} disabled={!!resending} onClick={()=>void resendVerification(member.user_id)}>
                  <MailCheck size={15}/>
                </button>}</>}
          </div></td>
        </tr>)}</tbody></table></div>}
      {maxPage>1&&<div className="mod-pager"><button className="mod-btn" disabled={page===1} onClick={()=>setMemberPage(page-1)}>Previous</button><span>Page {page} of {maxPage}</span><button className="mod-btn" disabled={page===maxPage} onClick={()=>setMemberPage(page+1)}>Next</button></div>}
    </Panel>
    <Panel title="Recent audit history">
      {!staff.audit.length?<Empty title="No activity recorded"/>:
        <div className="mod-scroll"><table><thead><tr><th>Time</th><th>Staff member</th><th>Action</th><th>Record</th><th>Reason</th></tr></thead><tbody>
          {staff.audit.slice((auditCurrent-1)*15,auditCurrent*15).map(entry=><tr key={entry.id}>
            <td>{new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:ctx.business.timezone}).format(new Date(entry.created_at))}</td>
            <td>{names.get(entry.actor_id)||"System"}</td><td>{titleCase(entry.action)}</td><td>{titleCase(entry.entity_type)}</td><td>{entry.reason||"—"}</td>
          </tr>)}
        </tbody></table></div>}
      {auditMax>1&&<div className="mod-pager"><button className="mod-btn" disabled={auditCurrent===1} onClick={()=>setAuditPage(auditCurrent-1)}>Previous</button><span>Page {auditCurrent} of {auditMax}</span><button className="mod-btn" disabled={auditCurrent===auditMax} onClick={()=>setAuditPage(auditCurrent+1)}>Next</button></div>}
    </Panel>
    {dialog&&<Dialog title={dialog==="create"?"Add staff account":"Edit staff role"} close={close}>
      <form className="mod-fields" onSubmit={submit} onChange={()=>setDirty(true)}>
        <fieldset disabled={creating||update.pending} className="mod-fields">
          {dialog==="create"?<>
            <Field label="Full name"><input name="full_name" autoComplete="name" maxLength={100} required/></Field>
            <Field label="Phone number"><input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24} required/></Field>
            <Field label="Gmail / email address"><input name="email" type="email" autoComplete="email" maxLength={254} required/></Field>
          </>:<p className="mod-desc">{dialog.full_name} · {dialog.email}</p>}
          <Field label="Role"><select name="role" defaultValue={dialog==="create"?"staff":dialog.role}>
            <option value="manager">Manager</option><option value="staff">Staff</option><option value="viewer">Viewer</option>
          </select></Field>
          {dialog==="create"&&<>
            <Field label="Initial password"><input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></Field>
            <Field label="Confirm password"><input name="confirm_password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></Field>
            <p className="mod-desc">Use at least 12 characters with uppercase, lowercase, a number and a symbol. This temporary password is never saved in the business database. A separate verification email will be sent; after verifying, staff must choose a new password before accessing the app.</p>
          </>}
          <Status value={update.feedback?.ok?null:update.feedback}/>
          <SaveButton pending={creating||update.pending} label={dialog==="create"?"Create Staff":"Save role"}/>
        </fieldset>
      </form>
    </Dialog>}
  </main>;
}
