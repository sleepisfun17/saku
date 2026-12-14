"use client";

"use client";

import Link from "next/link";
import { Check, FileUp } from "lucide-react";
import { m } from "motion/react";
import { EASE_OUT, STAGGER_STEP } from "./motion";
import type { SetupStep } from "@/db/setup";
import { format } from "@/i18n/errors";
import { useLocale } from "@/i18n/client";
import { ActionForm } from "./forms";
import { BudgetCreation } from "./budget-controls";

const hrefs: Record<Exclude<SetupStep, "categories">, string> = {
  settings: "/settings#cycle-settings",
  account: "/settings#accounts",
  assign: "/#envelopes",
  transaction: "/ledger",
};

export function SetupChecklist({ steps, groups }: { steps: { key: SetupStep; done: boolean }[]; groups: { id: string; name: string }[] }) {
  const { t } = useLocale();
  const done = steps.filter((step) => step.done).length;
  return <section className="panel setup-checklist" aria-labelledby="setup-title">
    <header className="setup-header">
      <div><h2 id="setup-title">{t.setup.title}</h2><p>{t.setup.intro}</p></div>
      <div className="setup-footer-actions">
        <Link className="button secondary" href="/guide">{t.setup.readGuide}</Link>
        <ActionForm operation="setup-dismiss" embedded className="setup-dismiss"><button type="submit" className="button subtle">{t.setup.dismiss}</button></ActionForm>
      </div>
    </header>
    <div className="setup-progress">
      <strong>{format(t.setup.progress, { done, total: steps.length })}</strong>
      <div className="setup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}
        aria-label={format(t.setup.progress, { done, total: steps.length })}><span style={{ width: `${(done / steps.length) * 100}%` }} /></div>
    </div>
    <ol className="setup-steps">
      {steps.map(({ key, done: complete }, index) => {
        const text = t.setup.steps[key];
        return <m.li key={key} className={`setup-step ${complete ? "is-done" : ""}`} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(index, 6) * STAGGER_STEP, ease: EASE_OUT }}>
          <span className="setup-step-mark" aria-hidden="true">{complete ? <Check size={15} /> : index + 1}</span>
          <div><strong>{text.title}{complete && <span className="sr-only"> ({t.setup.done})</span>}</strong><p>{text.why}</p></div>
          <div className="setup-step-actions">
            {key === "categories" ? (!complete && <BudgetCreation groups={groups} />)
              : !complete && <Link className="button secondary" href={hrefs[key]}>{text.action}</Link>}
          </div>
        </m.li>;
      })}
    </ol>
    <footer className="setup-footer">
      <span>{t.setup.orImport}</span>
      <Link className="button secondary" href="/settings/import"><FileUp size={16} /> {t.setup.importActual}</Link>
    </footer>
  </section>;
}
