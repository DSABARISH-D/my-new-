import { AuthScreen } from "@/components/auth-screen";
import { sessionContext } from "@/lib/data";
import {redirect} from "next/navigation";
export const metadata={title:"Staff sign in"};
export default async function LoginPage({searchParams}:{searchParams:Promise<{reason?:string}>}) {
  const [result,{reason}]=await Promise.all([sessionContext(),searchParams]);
  if(result.reason==="password") redirect("/reset-password");
  if(result.context && reason==="reauth") return <AuthScreen confirmEmail={result.context.user.email}/>;
  if(result.context) redirect("/dashboard");
  return <AuthScreen reason={reason}/>;
}
