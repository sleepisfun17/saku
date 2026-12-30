"use client";

import { useState } from "react";
import type { UpdateCheckResult } from "@/domain/updates";

export function UpdateCheck({ currentVersion, locale }: { currentVersion: string; locale: "en" | "id" }) {
  const isId = locale === "id";
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);

  async function checkUpdates() {
    setBusy(true);
    try {
      const res = await fetch("/api/updates", { cache: "no-store" });
      const data = (await res.json()) as UpdateCheckResult;
      setResult(data);
    } catch {
      setResult({ status: "error", currentVersion });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="app-updates" className="panel">
      <header className="panel-header">
        <div>
          <h2>{isId ? "Versi & Pembaruan" : "Version & Updates"}</h2>
          <p>
            {isId ? `Versi saat ini: v${currentVersion}` : `Current version: v${currentVersion}`}
          </p>
        </div>
        <button className="button secondary" type="button" disabled={busy} onClick={checkUpdates}>
          {busy
            ? (isId ? "Mengecek…" : "Checking…")
            : (isId ? "Cek pembaruan" : "Check for updates")}
        </button>
      </header>
      {result && (
        <div className="panel-body">
          {result.status === "up_to_date" && (
            <p className="muted" role="status">
              {isId
                ? `Kamu sudah memakai versi terbaru (v${result.currentVersion}).`
                : `You're on the latest version (v${result.currentVersion}).`}
            </p>
          )}
          {result.status === "update_available" && (
            <p role="status">
              {isId
                ? `Versi baru tersedia: v${result.latestVersion}. `
                : `Update available: v${result.latestVersion}. `}
              <a className="text-link" href={result.releaseUrl} target="_blank" rel="noreferrer">
                {isId ? "Buka halaman rilis →" : "Open release page →"}
              </a>
            </p>
          )}
          {result.status === "error" && (
            <p className="form-error" role="alert">
              {isId
                ? "Tidak bisa mengecek pembaruan (offline atau repo masih private)."
                : "Couldn't check for updates (offline or repository is private)."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
