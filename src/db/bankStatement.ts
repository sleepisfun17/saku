import { createHash } from "node:crypto";
import { and, eq, isNull, or } from "drizzle-orm";
import { readBankStatement } from "../domain/bankStatement";
import { readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { accounts, payees, statementMatches, transactions } from "./schema";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const normalize = (value: string) => value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const signature = (row: { date: string; amount: number }) => `${row.date}:${row.amount}`;
const fallbackKey = /^row:([0-9a-f]{64}):[1-9]\d*(?::([0-9a-f]{64}))?$/;

export function previewStatement(database: BudgetDatabase, accountId: string, input: string) {
  const { db } = database;
  const account = db.select().from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.closed, false))).get();
  if (!account) throw new RangeError("Choose an open account for this statement.");
  const { currencyDecimals: decimals, currencySymbol: symbol } = readSettings(database);
  const source = readBankStatement(input, decimals);
  const fileHash = hash(input);
  const repetitions = new Map<string, number>();
  const seenIds = new Map<string, string>();
  const groups = new Map<string, number>();
  const keyed = source.flatMap((entry) => {
    const identity = JSON.stringify([entry.date, entry.amount, normalize(entry.payee), normalize(entry.memo)]);
    const base = hash(identity);
    const count = (repetitions.get(base) ?? 0) + 1;
    repetitions.set(base, count);
    const key = entry.sourceId ? `id:${hash(entry.sourceId)}` : `row:${base}:${count}:${fileHash}`;
    if (entry.sourceId && seenIds.has(key)) {
      if (seenIds.get(key) !== identity) throw new RangeError("A statement transaction ID is attached to different rows.");
      return [];
    }
    seenIds.set(key, identity);
    groups.set(signature(entry), (groups.get(signature(entry)) ?? 0) + 1);
    return [{ ...entry, key, fallbackFingerprint: entry.sourceId ? undefined : base }];
  });

  const links = db.select().from(statementMatches).all();
  const imported = new Set(links.filter((link) => link.accountId === accountId).map(({ sourceKey }) => sourceKey));
  const linked = new Set(links.map(({ transactionId }) => transactionId));
  const possibleDuplicates = new Set<string>();
  for (const key of imported) {
    const fallback = fallbackKey.exec(key);
    // Legacy keys have no file hash. Their fingerprints also require review.
    if (fallback && fallback[2] !== fileHash) possibleDuplicates.add(fallback[1]);
  }
  const candidatesByKey = new Map<string, { id: string; label: string; payee: string; status: string }[]>();
  for (const { entry, name } of db.select({ entry: transactions, name: payees.name }).from(transactions)
    .leftJoin(payees, eq(payees.id, transactions.payeeId)).where(and(eq(transactions.accountId, accountId), isNull(transactions.parentTransactionId))).all()) {
    const key = signature(entry);
    if (!groups.has(key) || linked.has(entry.id)) continue;
    const candidates = candidatesByKey.get(key) ?? [];
    candidates.push({ id: entry.id, label: [name, entry.notes, entry.kind.replaceAll("_", " ")].filter(Boolean).join(" · "),
      payee: normalize(name || entry.notes), status: entry.status });
    candidatesByKey.set(key, candidates);
  }
  const rows = keyed.map(({ sourceId: _sourceId, fallbackFingerprint, ...entry }) => {
    if (imported.has(entry.key)) return { ...entry, candidates: [], suggested: "imported" };
    const candidates = candidatesByKey.get(signature(entry)) ?? [];
    if (fallbackFingerprint && possibleDuplicates.has(fallbackFingerprint)) return { ...entry, candidates, suggested: "skip" };
    if (candidates.length === 0) return { ...entry, candidates, suggested: "new" };
    const exact = candidates.filter(({ payee }) => payee && payee === normalize(entry.payee));
    const otherNamed = keyed.some((other) => other.key !== entry.key && !imported.has(other.key) &&
      signature(other) === signature(entry) && normalize(other.payee) === normalize(entry.payee));
    const suggested = exact.length === 1 && !otherNamed ? exact[0].id
      : candidates.length === 1 && groups.get(signature(entry)) === 1 && (!entry.payee || !candidates[0].payee) ? candidates[0].id : "skip";
    return { ...entry, candidates, suggested };
  });
  return { accountId, symbol, decimals, rows, token: hash(JSON.stringify([accountId, decimals, rows])) };
}

export function commitStatement(database: BudgetDatabase, accountId: string, input: string, token: string, selections: Record<string, string>) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const preview = previewStatement(database, accountId, input);
    if (preview.token !== token) throw new RangeError("The account or statement changed. Preview the statement again.");
    let added = 0;
    let matched = 0;
    let skipped = 0;
    const used = new Set<string>();
    for (const row of preview.rows) {
      const selected = selections[row.key] ?? row.suggested;
      if (selected === "skip" || row.suggested === "imported") { skipped++; continue; }
      let transactionId: string;
      if (selected === "new") {
        transactionId = saveLedgerEntry(database, { accountId, date: row.date, amount: row.amount,
          payeeName: row.payee, notes: row.memo, status: "cleared" });
        added++;
      } else {
        if (used.has(selected) || !row.candidates.some(({ id }) => id === selected)) {
          throw new RangeError("Each ledger transaction may be matched only once per import.");
        }
        transactionId = selected;
        used.add(transactionId);
        db.update(transactions).set({ status: "cleared" }).where(and(eq(transactions.status, "uncleared"),
          eq(transactions.accountId, accountId), or(eq(transactions.id, transactionId), eq(transactions.parentTransactionId, transactionId)))).run();
        matched++;
      }
      db.insert(statementMatches).values({ accountId, sourceKey: row.key, transactionId }).run();
    }
    return { added, matched, skipped };
  }).immediate();
}
