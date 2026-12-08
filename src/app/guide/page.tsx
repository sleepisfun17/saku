import Link from "next/link";
import { FileUp } from "lucide-react";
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
const sections: { anchor: GuideAnchor; key: SectionKey }[] = [
  { anchor: "envelope-budgeting", key: "envelopes" },
  { anchor: "pay-cycles", key: "cycles" },
  { anchor: "available-to-budget", key: "available" },
  { anchor: "leftovers", key: "leftovers" },
  { anchor: "transactions-and-reconciling", key: "transactions" },
  { anchor: "forecast", key: "forecast" },
  { anchor: "utang", key: "utang" },
  { anchor: "backups", key: "backups" },
];

export default async function GuidePage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const g: Guide = guides[locale];
  const stepKeys = Object.keys(g.gettingStarted.steps) as (keyof Guide["gettingStarted"]["steps"])[];
  const toc: { anchor: GuideAnchor; title: string }[] = [
    { anchor: "getting-started", title: g.gettingStarted.title },
    ...sections.map(({ anchor, key }) => ({ anchor, title: g[key].title })),
    { anchor: "glossary", title: g.glossary.title },
  ];
  return <>
    <PageHeader title={t.nav.guide} description={g.description} />
    <div className="guide-layout">
      <div className="guide-content">
        <section className="panel guide-section" id="getting-started" aria-labelledby="guide-getting-started">
          <h2 id="guide-getting-started">{g.gettingStarted.title}</h2>
          <p>{g.gettingStarted.intro}</p>
          <ol className="guide-steps">
            {stepKeys.map((key) => {
              const step = g.gettingStarted.steps[key];
              return <li key={key}><strong>{step.title}</strong>{step.text}
                <br /><Link className="text-link guide-step-action" href={stepLinks[key]}>{step.action}</Link></li>;
            })}
          </ol>
          <p>{g.gettingStarted.outro}</p>
          <div className="guide-actions">
            <Link className="button secondary" href="/settings/import"><FileUp size={16} /> {g.gettingStarted.importLink}</Link>
            <ActionForm operation="setup-show" label={g.gettingStarted.showAgain} className="guide-show-setup">{null}</ActionForm>
          </div>
        </section>
        {sections.map(({ anchor, key }) => {
          const section = g[key];
          return <section className="panel guide-section" id={anchor} key={anchor} aria-labelledby={`guide-${anchor}`}>
            <h2 id={`guide-${anchor}`}>{section.title}</h2>
            {section.paragraphs.map((text) => <p key={text}>{text}</p>)}
            {section.points.length > 0 && <ul>{section.points.map(({ lead, text }) => <li key={lead}><strong>{lead}:</strong> {text}</li>)}</ul>}
            {section.after.map((text) => <p key={text}>{text}</p>)}
          </section>;
        })}
        <section className="panel guide-section" id="glossary" aria-labelledby="guide-glossary">
          <h2 id="guide-glossary">{g.glossary.title}</h2>
          <p>{g.glossary.intro}</p>
          <dl className="guide-glossary">
            {Object.entries(g.glossary.terms).map(([key, { term, definition }]) => <div key={key}><dt>{term}</dt><dd>{definition}</dd></div>)}
          </dl>
        </section>
      </div>
      <nav className="panel guide-toc" aria-label={g.onThisPage}>
        <h2>{g.onThisPage}</h2>
        <ol>{toc.map(({ anchor, title }) => <li key={anchor}><a href={`#${anchor}`}>{title}</a></li>)}</ol>
      </nav>
    </div>
  </>;
}
