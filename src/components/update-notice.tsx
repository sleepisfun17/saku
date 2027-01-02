"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { useAppUpdates } from "./use-app-updates";

/** Restarts into the new version. Asks first when a transaction on the page isn't saved. */
export function RestartButton({ className }: { className: string }) {
  const { t } = useLocale();
  const [step, setStep] = useState<"ready" | "asked" | "restarting">("ready");
  const restart = () => {
    if (step === "ready" && document.querySelector("[data-unsaved]")) {
      setStep("asked");
      return;
    }
    setStep("restarting");
    window.sakuDesktop?.updates?.restart().catch((error) => { console.error(error); setStep("ready"); });
  };
  return <>
    <button type="button" className={`button primary ${className}`} disabled={step === "restarting"} onClick={restart} onBlur={() => { if (step === "asked") setStep("ready"); }}>
      {step === "restarting" ? t.updates.restarting : step === "asked" ? t.updates.restartAnyway : t.updates.restart}
    </button>
    {step === "asked" && <small role="alert">{t.updates.unsaved}</small>}
  </>;
}

export function UpdateProgress({ percent, label }: { percent: number; label: string }) {
  return <div className="update-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <span style={{ width: `${percent}%` }} />
  </div>;
}

/** The Windows app's update, in the sidebar. Shows nothing while there is no update. */
export function UpdateNotice() {
  const { t } = useLocale();
  const app = useAppUpdates();
  const [closed, setClosed] = useState(false);
  if (!app) return null;
  const { update } = app;
  const close = () => { setClosed(true); window.sakuDesktop?.updates?.seen().catch(console.error); };

  if (update?.status === "downloading") {
    const label = fill(t.updates.downloading, { version: update.version });
    return <div className="update-notice">
      <div className="update-line"><span>{label}</span><span className="number">{update.percent}%</span></div>
      <UpdateProgress percent={update.percent} label={label} />
    </div>;
  }
  if (update?.status === "ready") {
    return <div className="update-notice">
      <RestartButton className="update-restart" />
      <small role="status">{fill(t.updates.ready, { version: update.version })}</small>
    </div>;
  }
  if (!app.justUpdated || closed) return null;
  return <div className="update-notice">
    <div className="update-line"><span role="status">{fill(t.updates.updated, { version: app.version })}</span>
      <button type="button" className="update-close" aria-label={t.updates.dismiss} onClick={close}><X size={15} /></button></div>
    <small><a href={app.url} target="_blank" rel="noreferrer" onClick={close}>{t.updates.whatsNew}</a></small>
  </div>;
}
