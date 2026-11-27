import Link from "next/link";
import { BackupForm } from "@/components/backup-form";
import { PageHeader } from "@/components/page";

export const metadata = { title: "Budget backups" };

export default function BackupsPage() {
  return <>
    <PageHeader title="Budget backups" description="Download a copy of your Saku data or restore a saved copy."
      actions={<Link className="button secondary" href="/settings">Back to settings</Link>} />
    <div className="settings-stack">
      <section className="panel"><header className="panel-header"><h2>Download backup</h2>
        <a className="button primary" href="/api/backup" download>Download Saku backup</a></header>
      </section>
      <section className="panel"><header className="panel-header"><h2>Restore budget</h2></header><BackupForm /></section>
    </div>
  </>;
}
