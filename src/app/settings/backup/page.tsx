import Link from "next/link";
import { BackupForm } from "@/components/backup-form";
import { PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).imports.backupTitle };
}

export default async function BackupsPage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  return <>
    <PageHeader title={t.imports.backupTitle} description={t.imports.backupDesc}
      actions={<Link className="button secondary" href="/settings">{locale === "id" ? "Kembali ke pengaturan" : "Back to settings"}</Link>} />
    <div className="settings-stack">
      <section className="panel"><header className="panel-header"><h2>{t.imports.downloadBackup}</h2>
        <a className="button primary" href="/api/backup" download>{t.imports.downloadBackup}</a></header>
      </section>
      <section className="panel"><header className="panel-header"><h2>{t.imports.restoreBackup}</h2></header><BackupForm /></section>
    </div>
  </>;
}
