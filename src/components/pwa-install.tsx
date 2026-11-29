"use client";

import {useEffect,useState,useSyncExternalStore} from "react";
import {Download,X} from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome:"accepted"|"dismissed";platform:string}>;
};

const dismissalKey="sabarish-pwa-dismissed";
function dismissedThisSession() {
  try { return sessionStorage.getItem(dismissalKey)==="true"; }
  catch { return false; }
}
function rememberDismissal() {
  try { sessionStorage.setItem(dismissalKey,"true"); }
  catch { /* In-memory dismissal also works when browser storage is unavailable. */ }
}
function clientInstallState() {
  const standalone=window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & {standalone?:boolean}).standalone===true;
  if(standalone || dismissedThisSession()) return "hidden";
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "browser";
}
const subscribe=()=>()=>{};
const serverInstallState=()=>"hidden";

export function PwaInstall() {
  const [promptEvent,setPromptEvent]=useState<InstallPromptEvent|null>(null);
  const [open,setOpen]=useState(false);
  const [hidden,setHidden]=useState(false);
  const device=useSyncExternalStore(subscribe,clientInstallState,serverInstallState);
  const ios=device==="ios";

  useEffect(()=>{
    const capture=(event:Event)=>{
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
      setOpen(!dismissedThisSession());
    };
    const installedHandler=()=>{setHidden(true);setOpen(false);};
    window.addEventListener("beforeinstallprompt",capture);
    window.addEventListener("appinstalled",installedHandler);
    return ()=>{
      window.removeEventListener("beforeinstallprompt",capture);
      window.removeEventListener("appinstalled",installedHandler);
    };
  },[]);

  async function install() {
    if(!promptEvent)return;
    setPromptEvent(null);
    setOpen(false);
    try {
      await promptEvent.prompt();
      const choice=await promptEvent.userChoice;
      if(choice.outcome==="accepted")setHidden(true);
      else rememberDismissal();
    } catch { /* The browser can withdraw its one-use install prompt. */ }
  }

  function dismiss() {
    rememberDismissal();
    setOpen(false);
    setHidden(true);
  }

  if(hidden||device==="hidden"||(!open&&!ios))return null;

  return <aside className="pwa-install" role="region" aria-label="Install Sabarish Fast Food">
    <span className="pwa-install-icon"><Download size={18}/></span>
    <div>
      <strong>Install Sabarish</strong>
      <p>{promptEvent?"Add the app to your home screen for quick access.":"On iPhone or iPad, open Share and choose Add to Home Screen."}</p>
    </div>
    {promptEvent?<button type="button" className="pwa-install-action" onClick={install}>Install</button>:ios?<button type="button" className="pwa-install-action" onClick={dismiss}>Got it</button>:null}
    <button type="button" className="pwa-install-close" aria-label="Dismiss install prompt" onClick={dismiss}><X size={16}/></button>
  </aside>;
}
