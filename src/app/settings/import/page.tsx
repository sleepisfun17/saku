import Link from "next/link";
import { budgetDatabase, readSettings } from "@/db";
import { importedAllocationReferences } from "@/db/actualImport";
import { ImportForm } from "@/components/import-form";
import { RemoveActualImport } from "@/components/remove-actual-import";
import { cycleLabel, PageHeader } from "@/components/page";
import { formatMoney } from "@/domain/money";

export const metadata = { title: "Import Actual Budget" };

export default function ImportPage() {
  const database = budgetDatabase();
  const { currencySymbol } = readSettings(database);
  const references = importedAllocationReferences(database);
  return <>
    <PageHeader title="Import Actual Budget" description="Move your accounts, envelopes and transaction history into Saku."
      actions={<Link className="button secondary" href="/settings">Back to settings</Link>} />
    <ImportForm />
    {references.length > 0 && <section id="allocation-references" className="panel import-panel">
      <header className="panel-header"><div><h2>Imported allocation references</h2>
        <p>Original amounts from income categories and missing categories, saved for reference.</p></div></header>
      <div className="table-scroll"><table className="import-table">
        <thead><tr><th scope="col">Category in Actual</th><th scope="col">Pay cycle</th><th scope="col">Reason</th><th scope="col">Original amount</th></tr></thead>
        <tbody>{references.map(({ allocation, cycle, categoryName }) => <tr key={allocation.externalId}>
          <th scope="row">{allocation.sourceCategoryName || categoryName || allocation.sourceCategoryId || "No category recorded"}</th>
          <td>{cycleLabel(cycle.startDate, cycle.endDate)}</td>
          <td>{allocation.reason === "income" ? "Income category" : "Missing category"}</td>
          <td className="number">{formatMoney(allocation.sourceAmount, currencySymbol, 2)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    <RemoveActualImport />
  </>;
}
