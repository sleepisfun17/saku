import Link from "next/link";
import { EmptyState } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export default async function NotFound() {
  const t = getMessages(await getServerLocale());
  return <section className="panel">
    <EmptyState title={t.common.notFoundTitle}>{t.common.notFoundHint}</EmptyState>
    <div className="panel-body error-actions"><Link className="button primary" href="/">{t.common.backToBudget}</Link></div>
  </section>;
}
