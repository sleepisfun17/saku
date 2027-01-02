"use client";

import { useEffect, useState } from "react";
import { compareVersions, type UpdateCheckResult } from "@/domain/updates";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { RestartButton, UpdateProgress } from "./update-notice";
import { useAppUpdates } from "./use-app-updates";

/** `currentVersion` is the version of the server, which for a budget on this PC is the app's own. */
export function UpdateCheck({ currentVersion }: { currentVersion: string }) {
  const { t } = useLocale();
  const text = t.updates;
  const app = useAppUpdates();
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  useEffect(() => {
    window.sakuDesktop?.server().then((server) => setConnected(server !== null), console.error);
  }, []);

  /** Only looks. A browser and the portable app can't update Saku, so this links to the release. */
  async function look() {
    setBusy(true);
    try {
      const response = await fetch("/api/updates", { cache: "no-store" });
      setResult((await response.json()) as UpdateCheckResult);
    } catch {
      setResult({ status: "error", currentVersion });
    } finally {
      setBusy(false);
    }
  }

  const update = app?.update;
  const installed = app?.version ?? currentVersion;
  const found = result && "latestVersion" in result && compareVersions(result.latestVersion, installed) > 0 ? result : null;
  const working = update ? update.status === "checking" || update.status === "downloading" : busy;
  return (
    <section id="app-updates" className="panel" aria-labelledby="updates-title">
      <header className="panel-header">
        <div>
          <h2 id="updates-title">{text.title}</h2>
          {app ? <>
            <p>{fill(text.thisApp, { version: app.version })}</p>
            {connected && <p>{fill(text.yourServer, { version: currentVersion })}</p>}
          </> : <p>{fill(text.currentVersion, { version: currentVersion })}</p>}
        </div>
        {update?.status === "ready" ? <div className="update-action"><RestartButton className="" /></div>
          : <button className="button secondary" type="button" disabled={working}
            onClick={() => { if (update) window.sakuDesktop?.updates?.check().catch(console.error); else void look(); }}>
            {!working ? text.check : update?.status === "downloading" ? text.downloadingShort : text.checking}
          </button>}
      </header>
      {update ? <>
        {update.status === "downloading" && <div className="panel-body update-details">
          <div className="update-line">
            <span>{fill(text.downloading, { version: update.version })}{update.total > 0 && <> · <span className="number">{fill(text.size, { done: megabytes(update.transferred), total: megabytes(update.total) })}</span></>}</span>
            <span className="number">{update.percent}%</span>
          </div>
          <UpdateProgress percent={update.percent} label={fill(text.downloading, { version: update.version })} />
          <small>{text.keepUsing} <a className="text-link" href={update.url} target="_blank" rel="noreferrer">{text.whatsNew}</a></small>
        </div>}
        {update.status === "ready" && <div className="panel-body"><p role="status">{fill(text.readyDetail, { version: update.version })}</p></div>}
        {update.status === "current" && <div className="panel-body"><p className="muted" role="status">{fill(text.latest, { version: installed })}</p></div>}
        {update.status === "error" && <div className="panel-body"><p className="form-error" role="alert">{text.downloadFailed}</p></div>}
      </> : result && <div className="panel-body">
        {found ? <p role="status">{fill(text.available, { version: found.latestVersion })} <a className="text-link" href={found.releaseUrl} target="_blank" rel="noreferrer">{text.openRelease}</a></p>
          : result.status === "error" ? <p className="form-error" role="alert">{text.checkFailed}</p>
            : <p className="muted" role="status">{fill(text.latest, { version: installed })}</p>}
      </div>}
    </section>
  );
}

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);
