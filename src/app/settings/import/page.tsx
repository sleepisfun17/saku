import Link from "next/link";
import { budgetDatabase, readSettings } from "@/db";
import { importedAllocationReferences } from "@/db/actualImport";
import { ImportForm } from "@/components/import-form";
import { CompareActual } from "@/components/compare-actual";
import { RemoveActualImport } from "@/components/remove-actual-import";
import { cycleLabel, PageHeader } from "@/components/page";
import { formatMoney } from "@/domain/money";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).imports.actualTitle };
}

export default async function ImportPage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, dateFormat } = readSettings(database);
  const accounts = database.sqlite.prepare("SELECT id, name FROM accounts ORDER BY sort_order, name").all() as Array<{ id: string; name: string }>;
  const references = importedAllocationReferences(database);
  return <>
    <PageHeader title={t.imports.actualTitle} description={t.imports.actualDesc}
      actions={<Link className="button secondary" href="/settings">{locale === "id" ? "Kembali ke pengaturan" : "Back to settings"}</Link>} />
    <ImportForm />
    <CompareActual accounts={accounts} currencySymbol={currencySymbol} currencyDecimals={currencyDecimals} locale={locale} />
    {references.length > 0 && <section id="allocation-references" className="panel import-panel">
      <header className="panel-header"><div><h2>{locale === "id" ? "Referensi alokasi impor" : "Imported allocation references"}</h2>
        <p>{locale === "id" ? "Jumlah asli dari kategori pemasukan dan kategori yang hilang." : "Original amounts from income categories and missing categories, saved for reference."}</p></div></header>
      <div className="table-scroll"><table className="import-table">
        <thead><tr><th scope="col">{t.budget.categoryCol}</th><th scope="col">{t.budget.payCycleView}</th><th scope="col">{locale === "id" ? "Alasan" : "Reason"}</th><th scope="col">{t.common.amount}</th></tr></thead>
        <tbody>{references.map(({ allocation, cycle, categoryName }) => <tr key={allocation.externalId}>
          <th scope="row">{allocation.sourceCategoryName || categoryName || allocation.sourceCategoryId || t.common.uncategorized}</th>
          <td>{cycleLabel(cycle.startDate, cycle.endDate, locale, dateFormat)}</td>
          <td>{allocation.reason === "income" ? t.budget.income : (locale === "id" ? "Kategori hilang" : "Missing category")}</td>
          <td className="number">{formatMoney(allocation.sourceAmount, currencySymbol, 2)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    <RemoveActualImport />
  </>;
}
