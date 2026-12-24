import Link from "next/link";
import {
  ArrowLeftRight,
  CalendarClock,
  CalendarDays,
  Check,
  FileUp,
  HardDriveDownload,
  Layers3,
  RefreshCw,
  UsersRound,
  Wallet,
} from "lucide-react";
import { budgetDatabase } from "@/db";
import { setupProgress } from "@/db/setup";
import { ActionForm } from "@/components/forms";
import { PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { guide as guides, type Guide, type GuideAnchor } from "@/i18n/guide";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).nav.guide };
}

const stepLinks = {
  settings: "/settings#cycle-settings",
  account: "/settings#accounts",
  categories: "/",
  assign: "/#envelopes",
  transaction: "/ledger",
} as const;

type SectionKey = "envelopes" | "cycles" | "available" | "leftovers" | "transactions" | "forecast" | "utang" | "backups";

const sections: { anchor: GuideAnchor; key: SectionKey; icon: typeof Wallet }[] = [
  { anchor: "envelope-budgeting", key: "envelopes", icon: Wallet },
  { anchor: "pay-cycles", key: "cycles", icon: CalendarDays },
  { anchor: "available-to-budget", key: "available", icon: Layers3 },
  { anchor: "leftovers", key: "leftovers", icon: RefreshCw },
  { anchor: "transactions-and-reconciling", key: "transactions", icon: ArrowLeftRight },
  { anchor: "forecast", key: "forecast", icon: CalendarClock },
  { anchor: "utang", key: "utang", icon: UsersRound },
  { anchor: "backups", key: "backups", icon: HardDriveDownload },
];

const sectionActions: Record<SectionKey, { en: string; id: string; href: string }[]> = {
  envelopes: [{ en: "Open Budget", id: "Buka Budget", href: "/#envelopes" }],
  cycles: [{ en: "Pay cycle settings", id: "Atur gajian", href: "/settings#cycle-settings" }],
  available: [{ en: "Open Budget", id: "Buka Budget", href: "/" }],
  leftovers: [{ en: "Category rules", id: "Aturan kategori", href: "/#envelopes" }],
  transactions: [
    { en: "Transactions", id: "Transaksi", href: "/ledger" },
    { en: "Import statement", id: "Impor mutasi", href: "/ledger/import" },
    { en: "Payee rules", id: "Aturan payee", href: "/settings#rules-settings" },
  ],
  forecast: [{ en: "Open Forecast", id: "Buka Proyeksi", href: "/forecast" }, { en: "Open Bills", id: "Buka Tagihan", href: "/bills" }],
  utang: [{ en: "Open Loans", id: "Buka Utang", href: "/utang" }],
  backups: [
    { en: "Backup & restore", id: "Backup & restore", href: "/settings/backup" },
    { en: "Import from Actual", id: "Impor dari Actual", href: "/settings/import" },
    { en: "Reset budget", id: "Reset budget", href: "/settings#danger-zone" },
  ],
};

const glossaryAnchors: Partial<Record<keyof Guide["glossary"]["terms"], GuideAnchor>> = {
  envelope: "envelope-budgeting",
  assigned: "envelope-budgeting",
  availableToBudget: "available-to-budget",
  payCycle: "pay-cycles",
  onBudget: "available-to-budget",
  rollover: "leftovers",
  fundingGoal: "envelope-budgeting",
  cleared: "transactions-and-reconciling",
  reconcile: "transactions-and-reconciling",
  payee: "transactions-and-reconciling",
  transfer: "transactions-and-reconciling",
  split: "transactions-and-reconciling",
  utang: "utang",
  minorUnits: "getting-started",
};

export default async function GuidePage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const g: Guide = guides[locale];
  const progress = setupProgress(budgetDatabase());
  const doneByKey = new Map(progress.steps.map((s) => [s.key, s.done]));
  const stepKeys = Object.keys(g.gettingStarted.steps) as (keyof Guide["gettingStarted"]["steps"])[];
  const toc: { anchor: GuideAnchor; title: string }[] = [
    { anchor: "getting-started", title: g.gettingStarted.title },
    ...sections.map(({ anchor, key }) => ({ anchor, title: g[key].title })),
    { anchor: "glossary", title: g.glossary.title },
  ];

  return (
    <>
      <PageHeader title={t.nav.guide} description={g.description} />
      <div className="guide-layout">
        <div className="guide-content">
          <section className="panel guide-section" id="getting-started" aria-labelledby="guide-getting-started">
            <h2 id="guide-getting-started">{g.gettingStarted.title}</h2>
            <p>{g.gettingStarted.intro}</p>
            <ol className="guide-step-cards">
              {stepKeys.map((key, index) => {
                const step = g.gettingStarted.steps[key];
                const done = doneByKey.get(key) ?? false;
                return (
                  <li key={key} className={`guide-step-card${done ? " done" : ""}`}>
                    <div className="guide-step-head">
                      <span className="guide-step-num">{index + 1}</span>
                      <strong>{step.title}</strong>
                      {done && (
                        <span className="guide-step-done">
                          <Check size={13} /> {locale === "id" ? "Selesai" : "Done"}
                        </span>
                      )}
                    </div>
                    <p>{step.text}</p>
                    <Link className="button secondary guide-step-btn" href={stepLinks[key]}>
                      {step.action} →
                    </Link>
                  </li>
                );
              })}
            </ol>
            <p>{g.gettingStarted.outro}</p>
            <div className="guide-actions">
              <Link className="button secondary" href="/settings/import">
                <FileUp size={16} /> {g.gettingStarted.importLink}
              </Link>
              <ActionForm operation="setup-show" label={g.gettingStarted.showAgain} className="guide-show-setup">
                {null}
              </ActionForm>
            </div>
          </section>

          {sections.map(({ anchor, key, icon: Icon }) => {
            const section = g[key];
            const actions = sectionActions[key];
            return (
              <section className="panel guide-section" id={anchor} key={anchor} aria-labelledby={`guide-${anchor}`}>
                <h2 id={`guide-${anchor}`} className="guide-section-title">
                  <Icon size={18} /> {section.title}
                </h2>
                {section.paragraphs.map((text) => (
                  <p key={text}>{text}</p>
                ))}
                {section.points.length > 0 && (
                  <dl className="guide-points">
                    {section.points.map(({ lead, text }) => (
                      <div key={lead} className="guide-point-row">
                        <dt>{lead}</dt>
                        <dd>{text}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {section.after.map((text) => (
                  <p key={text}>{text}</p>
                ))}
                {actions.length > 0 && (
                  <div className="guide-actions">
                    {actions.map((act) => (
                      <Link key={act.href + act.en} className="button secondary" href={act.href}>
                        {locale === "id" ? act.id : act.en} →
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            );
          })}

          <section className="panel guide-section" id="glossary" aria-labelledby="guide-glossary">
            <h2 id="guide-glossary">{g.glossary.title}</h2>
            <p>{g.glossary.intro}</p>
            <dl className="guide-glossary">
              {Object.entries(g.glossary.terms).map(([key, { term, definition }]) => {
                const target = glossaryAnchors[key as keyof Guide["glossary"]["terms"]];
                return (
                  <div key={key}>
                    <dt>{target ? <a className="text-link" href={`#${target}`}>{term}</a> : term}</dt>
                    <dd>{definition}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        </div>

        <nav className="panel guide-toc" aria-label={g.onThisPage}>
          <h2>{g.onThisPage}</h2>
          <ol>
            {toc.map(({ anchor, title }) => (
              <li key={anchor}>
                <a href={`#${anchor}`}>{title}</a>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </>
  );
}
