"use client";

import { useEffect } from "react";
import { EmptyState } from "@/components/page";
import { useLocale } from "@/i18n/client";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useLocale();
  useEffect(() => { console.error(error); }, [error]);
  return <section className="panel" role="alert">
    <EmptyState title={t.common.loadFailedTitle}>{t.common.loadFailedHint}</EmptyState>
    <div className="panel-body error-actions"><button type="button" className="button primary" onClick={() => retry()}>{t.common.tryAgain}</button></div>
  </section>;
}
