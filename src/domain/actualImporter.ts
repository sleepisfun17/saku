import AdmZip from "adm-zip";
import Database from "better-sqlite3";
import type { accounts, categories, categoryGroups, payees, transactions } from "../db/schema";
import { assertDate } from "./cycleEngine";
import { minorUnits, sumMoney } from "./money";

type Account = typeof accounts.$inferInsert;
type Category = typeof categories.$inferInsert;
type Group = typeof categoryGroups.$inferInsert;
type Payee = typeof payees.$inferInsert;
type Transaction = typeof transactions.$inferInsert;
type Row = Record<string, unknown>;

export const maxActualZipBytes = 100 * 1024 * 1024;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function id(value: unknown): string {
  const key = text(value);
  if (!key) throw new Error("An Actual Budget row is missing its identifier.");
  return key;
}

function flag(value: unknown): boolean {
  return value === 1n || value === 1;
}

function amount(value: unknown): number {
  if (typeof value !== "bigint" && typeof value !== "number") throw new Error("The backup contains an invalid monetary value.");
  return minorUnits(value);
}

export function convertActualAmount(cents: number, decimals: number): number {
  const value = BigInt(minorUnits(cents));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 2) throw new RangeError("Use a currency scale from 0 to 2.");
  const divisor = 10n ** BigInt(2 - decimals);
  const magnitude = value < 0n ? -value : value;
  const rounded = (magnitude + divisor / 2n) / divisor;
  return minorUnits(value < 0n ? -rounded : rounded);
}

function monthKey(value: unknown): string {
  const compact = String(value).replaceAll("-", "");
  if (!/^\d{6}$/.test(compact)) throw new Error("The backup contains an invalid budget month.");
  return assertDate(`${compact.slice(0, 4)}-${compact.slice(4)}-01`).slice(0, 7);
}

function transactionDate(value: unknown): string {
  const compact = String(value).replaceAll("-", "");
  if (!/^\d{8}$/.test(compact)) throw new Error("The backup contains an invalid transaction date.");
  return assertDate(`${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6)}`);
}

function accountType(row: Row): Account["type"] {
  const label = `${text(row.type)} ${text(row.subtype)}`.toLowerCase();
  if (/credit/.test(label)) return "credit_card";
  if (/saving/.test(label)) return "savings";
  if (/invest|brokerage/.test(label)) return "investment";
  if (/wallet/.test(label)) return "e_wallet";
  if (/cash/.test(label)) return "cash";
  return flag(row.offbudget) ? "other" : "checking";
}

function loadRows(db: Database.Database, table: string, { required = true, includeDeleted = false } = {}): Row[] {
  const entry = db.prepare("SELECT type FROM sqlite_schema WHERE name = ?").get(table) as { type: string } | undefined;
  if (!entry && !required) return [];
  if (entry?.type !== "table") throw new Error(`The Actual Budget backup is missing its ${table} table.`);
  return (db.prepare(`SELECT * FROM "${table}"`).safeIntegers().all() as Row[])
    .filter((row) => includeDeleted || !flag(row.tombstone));
}

function sorted(rows: Row[]): Row[] {
  return rows.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || text(a.id).localeCompare(text(b.id)));
}

function reference(value: unknown, existing: ReadonlyMap<string, unknown>, mapping?: ReadonlyMap<string, string>) {
  const key = text(value);
  const target = mapping?.get(key) || key;
  return existing.has(target) ? target : null;
}

function convertSplits(entries: Transaction[], originalAmounts: ReadonlyMap<string, number>, decimals: number) {
  const childrenByParent = new Map<string, Transaction[]>();
  const divisor = 10n ** BigInt(2 - decimals);
  let unbalancedSplits = 0;
  for (const entry of entries) {
    if (entry.parentTransactionId) {
      const children = childrenByParent.get(entry.parentTransactionId) ?? [];
      children.push(entry);
      childrenByParent.set(entry.parentTransactionId, children);
    }
  }

  for (const parent of entries.filter(({ isSplitParent }) => isSplitParent)) {
    const children = childrenByParent.get(parent.id);
    if (!children?.length) {
      unbalancedSplits++;
      parent.isSplitParent = false;
      continue;
    }
    const originalTotal = sumMoney(children.map(({ id }) => originalAmounts.get(id)!));
    const balanced = originalTotal === originalAmounts.get(parent.id);
    if (!balanced) unbalancedSplits++;
    const convertedTotal = sumMoney(children.map(({ amount }) => amount));
    let residual = sumMoney([convertActualAmount(originalTotal, decimals), -convertedTotal]);
    if (residual === 0) continue;
    // Keep transfer amounts intact and distribute rounding over children that rounded away from the target.
    const direction = Math.sign(residual);
    const ordinary = children.filter(({ kind }) => kind !== "transfer").map((entry) => ({
      entry, error: Number(BigInt(originalAmounts.get(entry.id)!) - BigInt(entry.amount) * divisor) * direction,
    })).filter(({ error }) => error > 0).sort((a, b) => b.error - a.error || a.entry.id.localeCompare(b.entry.id));
    for (const { entry } of ordinary) {
      entry.amount = sumMoney([entry.amount, direction]);
      residual -= direction;
      if (!residual) break;
    }
    if (balanced && residual && parent.kind !== "transfer") parent.amount = sumMoney([parent.amount, -residual]);
  }
  return unbalancedSplits;
}

type AllocationKey = { externalId: string; nominalMonth: string };
type ActualAllocation = AllocationKey & (
  { kind: "envelope"; categoryId: string; amount: number; sourceCarryover: boolean | null }
  | { kind: "income" | "missing_category"; categoryId: string | null; sourceAmount: number; sourceCarryover: boolean;
    sourceCategoryId: string | null; sourceCategoryName: string | null }
);

export interface ActualBackup {
  name: string;
  accounts: Account[];
  categoryGroups: Group[];
  categories: Category[];
  payees: Payee[];
  transactions: Transaction[];
  allocations: ActualAllocation[];
  rolloverThrough: string | null;
  roundedAmounts: number;
  unbalancedSplits: number;
}

function readActualTables(db: Database.Database, metadata: Row, decimals: number): ActualBackup {
  let roundedAmounts = 0;
  const convert = (value: number) => {
    const converted = convertActualAmount(value, decimals);
    if (BigInt(converted) * (10n ** BigInt(2 - decimals)) !== BigInt(value)) roundedAmounts++;
    return converted;
  };

  const groups = sorted(loadRows(db, "category_groups")).map((row, sortOrder): Group => ({
    id: id(row.id), externalId: id(row.id), name: text(row.name) || "Unnamed group", sortOrder,
    isIncome: flag(row.is_income), hidden: flag(row.hidden),
  }));
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const sourceCategories = loadRows(db, "categories", { includeDeleted: true });
  const sourceCategoryNames = new Map(sourceCategories.map((row) => [text(row.id), text(row.name)]));
  const categoryRows = sorted(sourceCategories.filter((row) => !flag(row.tombstone)));
  const importedCategories = categoryRows.map((row, sortOrder): Category => {
    const groupId = id(row.cat_group);
    if (!groupsById.has(groupId)) throw new Error(`An Actual category references missing group ${groupId}.`);
    return { id: id(row.id), externalId: id(row.id), name: text(row.name) || "Unnamed category", groupId,
      sortOrder, isIncome: flag(row.is_income) || groupsById.get(groupId)?.isIncome, hidden: flag(row.hidden) };
  });
  const categoriesById = new Map(importedCategories.map((category) => [category.id, category]));
  const categoryMap = new Map(loadRows(db, "category_mapping", { required: false }).map((row) => [id(row.id), text(row.transferId)]));

  const importedAccounts = sorted(loadRows(db, "accounts")).map((row, sortOrder): Account => ({
    id: id(row.id), externalId: id(row.id), name: text(row.name) || "Unnamed account", sortOrder,
    type: accountType(row), onBudget: !flag(row.offbudget), closed: flag(row.closed),
  }));
  const accountsById = new Map(importedAccounts.map((account) => [account.id, account]));
  const importedPayees = loadRows(db, "payees").map((row): Payee => {
    const transferAccountId = reference(row.transfer_acct, accountsById);
    const accountName = transferAccountId ? accountsById.get(transferAccountId)?.name : null;
    return { id: id(row.id), externalId: id(row.id), transferAccountId,
      name: text(row.name) || (accountName ? `Transfer · ${accountName}` : "Unnamed payee") };
  });
  const payeesById = new Map(importedPayees.map((payee) => [payee.id, payee]));
  const payeeMap = new Map(loadRows(db, "payee_mapping", { required: false }).map((row) => [id(row.id), text(row.targetId)]));

  const originalAmounts = new Map<string, number>();
  const entries = loadRows(db, "transactions").flatMap((row): Transaction[] => {
    // Actual's live transaction view also excludes unfinished sync rows.
    if (row.date == null || !row.acct || (flag(row.isChild) && !row.parent_id)) return [];
    const key = id(row.id);
    const accountId = id(row.acct);
    if (!accountsById.has(accountId)) throw new Error(`An Actual transaction references missing account ${accountId}.`);
    const cents = amount(row.amount ?? 0);
    originalAmounts.set(key, cents);
    const payeeId = reference(row.description, payeesById, payeeMap);
    const categoryId = reference(row.category, categoriesById, categoryMap);
    const parentTransactionId = flag(row.isChild) ? id(row.parent_id) : null;
    const transferTransactionId = text(row.transferred_id) || null;
    const kind = transferTransactionId || (payeeId && payeesById.get(payeeId)?.transferAccountId) ? "transfer"
      : flag(row.starting_balance_flag) ? "opening_balance" : "regular";
    return [{ id: key, externalId: key, accountId, date: transactionDate(row.date), amount: convert(cents),
      payeeId, categoryId: flag(row.isParent) ? null : categoryId, notes: text(row.notes),
      status: flag(row.reconciled) ? "reconciled" : flag(row.cleared) ? "cleared" : "uncleared",
      kind, isSplitParent: flag(row.isParent), parentTransactionId, transferTransactionId }];
  });

  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  for (const entry of entries) {
    if (entry.parentTransactionId) {
      const parent = entriesById.get(entry.parentTransactionId);
      if (!parent?.isSplitParent || parent.accountId !== entry.accountId || parent.date !== entry.date) {
        throw new Error(`Actual split child ${entry.id} has an invalid parent.`);
      }
    }
    if (entry.transferTransactionId) {
      const counterpart = entriesById.get(entry.transferTransactionId);
      if (!counterpart) entry.transferTransactionId = null;
      else {
        if (counterpart.accountId === entry.accountId || (counterpart.transferTransactionId && counterpart.transferTransactionId !== entry.id)) {
          throw new Error(`Actual transfer ${entry.id} has conflicting links.`);
        }
        counterpart.kind = "transfer";
        counterpart.transferTransactionId = entry.id;
      }
    }
  }
  const unbalancedSplits = convertSplits(entries, originalAmounts, decimals);

  const hasCarryover = Boolean(db.prepare("SELECT 1 FROM pragma_table_info('zero_budgets') WHERE name = 'carryover'").get());
  const allocations = loadRows(db, "zero_budgets", { required: false }).map((row): ActualAllocation => {
    const categoryId = reference(row.category, categoriesById, categoryMap);
    const nominalMonth = monthKey(row.month);
    const sourceCategoryId = text(row.category) || null;
    const externalId = text(row.id) || `${nominalMonth}-${sourceCategoryId ?? "no-category"}`;
    const sourceAmount = amount(row.amount ?? 0);
    if (categoryId && !categoriesById.get(categoryId)?.isIncome) {
      return { kind: "envelope", externalId, nominalMonth, categoryId, amount: convert(sourceAmount),
        sourceCarryover: hasCarryover ? flag(row.carryover) : null };
    }
    const sourceCategoryName = (sourceCategoryId && sourceCategoryNames.get(sourceCategoryId))
      || (categoryId && categoriesById.get(categoryId)?.name) || null;
    return { kind: categoryId ? "income" : "missing_category", externalId, nominalMonth, categoryId, sourceCategoryId,
      sourceCategoryName, sourceAmount, sourceCarryover: flag(row.carryover) };
  });

  // Actual treats omitted expense rows as carryover disabled. Apply that default only within the backup's history.
  let rolloverThrough: string | null = null;
  if (hasCarryover) {
    for (const { date } of entries) {
      const month = date.slice(0, 7);
      if (!rolloverThrough || month > rolloverThrough) rolloverThrough = month;
    }
    for (const { nominalMonth } of allocations) {
      if (!rolloverThrough || nominalMonth > rolloverThrough) rolloverThrough = nominalMonth;
    }
  }

  return { name: text(metadata.budgetName) || text(metadata.name) || "Actual Budget", accounts: importedAccounts,
    categoryGroups: groups, categories: importedCategories, payees: importedPayees, transactions: entries,
    allocations, rolloverThrough, roundedAmounts, unbalancedSplits };
}

export function parseActualZip(input: Buffer, decimals: number): ActualBackup {
  convertActualAmount(0, decimals);
  if (input.length > maxActualZipBytes) throw new RangeError("The backup ZIP exceeds 100 MB.");
  const zip = new AdmZip(input);
  const entries = zip.getEntries();
  const files = (name: string) => entries.filter((entry) => !entry.isDirectory && entry.entryName.split("/").at(-1) === name);
  const [sqliteFiles, metadataFiles] = [files("db.sqlite"), files("metadata.json")];
  if (sqliteFiles.length !== 1 || metadataFiles.length !== 1) {
    throw new RangeError("The ZIP must contain one db.sqlite and one metadata.json from Actual Budget.");
  }
  const [sqliteFile] = sqliteFiles;
  const [metadataFile] = metadataFiles;
  if (!sqliteFile.header.size || !metadataFile.header.size) throw new RangeError("The backup ZIP contains an empty database or metadata file.");
  if (sqliteFile.header.size > 250 * 1024 * 1024 || metadataFile.header.size > 1024 * 1024) {
    throw new RangeError("The uncompressed files exceed the import size limit.");
  }
  const metadataBytes = metadataFile.getData();
  if (metadataBytes.length !== metadataFile.header.size) throw new RangeError("The metadata file does not match its declared size.");
  let metadata: unknown;
  try { metadata = JSON.parse(metadataBytes.toString("utf8")); }
  catch { throw new RangeError("Invalid Actual Budget metadata."); }
  if (typeof metadata !== "object" || !metadata || Array.isArray(metadata)) throw new RangeError("Invalid Actual Budget metadata.");
  const sqliteBytes = sqliteFile.getData();
  if (sqliteBytes.length !== sqliteFile.header.size) throw new RangeError("The database file does not match its declared size.");
  const db = new Database(sqliteBytes);
  try {
    db.pragma("query_only = ON");
    db.pragma("trusted_schema = OFF");
    return readActualTables(db, metadata as Row, decimals);
  } finally {
    db.close();
  }
}
