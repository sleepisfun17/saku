import { and, eq, inArray, isNull, or, sql, sum, type SQL } from "drizzle-orm";
import { formatMoney, minorUnits } from "../domain/money";
import { ledgerPageSize, splitFilter, transfersFilter, uncategorizedFilter, type LedgerQuery, type LedgerSort } from "../domain/ledgerQuery";
import type { Messages } from "../i18n";
import { readSettings, type BudgetDatabase } from ".";
import { ledgerAccounts, ledgerPayeesAndCategories } from "./ledger";
import { transactions } from "./schema";

const prepared = new WeakSet<BudgetDatabase["sqlite"]>();

/** SQLite only lowercases A–Z and can't format money, so searching and sorting borrow these. */
function addTextFunctions({ sqlite }: BudgetDatabase) {
  if (prepared.has(sqlite)) return;
  sqlite.function("saku_fold", { deterministic: true }, (text) => String(text ?? "").trim().toLowerCase());
  sqlite.function("saku_money", { deterministic: true }, (amount, symbol, decimals) =>
    formatMoney(Math.abs(Number(amount)), String(symbol), Number(decimals)));
  prepared.add(sqlite);
}

/** Every transaction with the names the page shows for it. Parts of a split are left out. */
function namedTransactions(t: Messages) {
  return sql`(
    select t.id, t.date, t.amount, t.status, t.kind, t.notes, t.account_id, t.category_id, t.is_split_parent, a.name as account_name,
      coalesce(nullif(p.name, ''), case when other.id is not null then ${t.ledger.transferPrefix} || ' · ' || other_account.name end,
        case t.kind when 'utang' then ${t.ledger.loanLabel} when 'opening_balance' then ${t.ledger.openingBalance} else '' end) as payee_name,
      case when t.is_split_parent then coalesce((
        select group_concat(name, ', ') from (
          select coalesce(nullif(c.name, ''), ${t.common.uncategorized}) as name from transactions part
          left join categories c on c.id = part.category_id where part.parent_transaction_id = t.id
          group by 1 order by max(abs(part.amount)) desc)), '')
      else coalesce(nullif(category.name, ''), case t.kind when 'utang' then ${t.ledger.loanActivity} else '' end) end as category_name
    from transactions t
    join accounts a on a.id = t.account_id
    left join payees p on p.id = t.payee_id
    left join categories category on category.id = t.category_id
    left join transactions other on other.id = t.transfer_transaction_id
    left join accounts other_account on other_account.id = other.account_id
    where t.parent_transaction_id is null
  ) named`;
}

const sortColumns: Record<LedgerSort, SQL> = {
  date: sql`date`,
  payeeName: sql`saku_fold(payee_name)`,
  notes: sql`saku_fold(notes)`,
  accountName: sql`saku_fold(account_name)`,
  categoryName: sql`saku_fold(category_name)`,
  payment: sql`max(-amount, 0)`,
  deposit: sql`max(amount, 0)`,
  status: sql`status`,
};

/** These transactions with their split parts and the other side of each transfer, which a form needs to edit them. */
export function entriesToEdit({ db }: BudgetDatabase, ids: string[]) {
  const rows = db.select().from(transactions).where(or(inArray(transactions.id, ids), inArray(transactions.parentTransactionId, ids)))
    .orderBy(transactions.date, transactions.id).all();
  const known = new Set(rows.map(({ id }) => id));
  const linkedIds = rows.flatMap(({ transferTransactionId: id }) => (id && !known.has(id) ? [id] : []));
  return [...rows, ...db.select().from(transactions).where(inArray(transactions.id, linkedIds)).all()];
}

/** One page of transactions, with the parts and other side of each, and what the page's forms need. */
export function ledgerPage(database: BudgetDatabase, query: LedgerQuery, { today, t }: { today: string; t: Messages }) {
  const { db, sqlite } = database;
  addTextFunctions(database);
  return sqlite.transaction(() => {
    const accounts = ledgerAccounts(database);
    const selected = accounts.find(({ id }) => id === query.account);
    const { currencySymbol, currencyDecimals } = readSettings(database);

    const filters: SQL[] = [];
    if (selected) filters.push(sql`account_id = ${selected.id}`);
    if (query.status) filters.push(sql`status = ${query.status}`);
    if (query.category === uncategorizedFilter) filters.push(sql`not is_split_parent and category_id is null`);
    else if (query.category === splitFilter) filters.push(sql`is_split_parent`);
    else if (query.category) {
      filters.push(sql`(category_id = ${query.category} or exists (select 1 from transactions part
        where part.parent_transaction_id = named.id and part.category_id = ${query.category}))`);
    }
    if (query.payee === transfersFilter) filters.push(sql`kind = 'transfer'`);
    else if (query.payee) filters.push(sql`saku_fold(payee_name) = ${query.payee}`);
    const search = query.search.trim().toLowerCase();
    if (search) {
      filters.push(sql`instr(saku_fold(date || ' ' || payee_name || ' ' || account_name || ' ' || category_name || ' ' || notes
        || ' ' || saku_money(amount, ${currencySymbol}, ${currencyDecimals})), ${search}) > 0`);
    }
    const direction = query.descending ? sql`desc` : sql`asc`;
    const order = query.sort === "date" ? sql`date ${direction}, id ${direction}` : sql`${sortColumns[query.sort]} ${direction}, date desc, id desc`;
    // Reads every matching id once. Counting first and then reading a page would search twice.
    const matching = db.values<[string]>(sql`select id from ${namedTransactions(t)}
      where ${filters.length ? sql.join(filters, sql` and `) : sql`true`} order by ${order}`);
    const total = matching.length;
    const page = Math.min(query.page, Math.max(1, Math.ceil(total / ledgerPageSize)));
    const rowIds = matching.slice((page - 1) * ledgerPageSize, page * ledgerPageSize).map(([id]) => id);

    return { accounts, ...ledgerPayeesAndCategories(database), entries: entriesToEdit(database, rowIds), rowIds, coveredPayments: coveredPayments(database, rowIds), total, page,
      running: selected ? runningBalances(database, selected.id, rowIds, today) : null };
  }).deferred();
}

/** What each transfer from a backup account was for, by the ID of either side. */
function coveredPayments({ db }: BudgetDatabase, rowIds: string[]) {
  if (!rowIds.length) return {};
  const rows = db.all<{ id: string; label: string | null }>(sql`
    select row.id, coalesce(nullif(p.name, ''), nullif(payment.notes, ''), c.name) as label from transactions row
    join transactions cover on cover.id = row.id or cover.id = row.transfer_transaction_id
    join transactions payment on payment.id = cover.covers_transaction_id
    left join payees p on p.id = payment.payee_id left join categories c on c.id = payment.category_id
    where row.id in ${rowIds}`);
  return Object.fromEntries(rows.flatMap(({ id, label }) => (label ? [[id, label]] : [])));
}

export type LedgerPage = ReturnType<typeof ledgerPage>;

function runningBalances({ db }: BudgetDatabase, accountId: string, rowIds: string[], today: string) {
  const inAccount = and(eq(transactions.accountId, accountId), isNull(transactions.parentTransactionId));
  const balances = db.all<{ id: string; balance: number }>(sql`select id, balance from (
    select id, sum(amount) over (order by date, id rows unbounded preceding) as balance from ${transactions} where ${inAccount}
  ) where ${rowIds.length ? sql`id in ${rowIds}` : sql`false`}`);
  const todayBalance = db.select({ total: sum(transactions.amount).mapWith(Number) }).from(transactions)
    .where(and(inAccount, sql`${transactions.date} <= ${today}`)).get()?.total ?? 0;
  return { byTransaction: Object.fromEntries(balances.map(({ id, balance }) => [id, minorUnits(balance)])), todayBalance: minorUnits(todayBalance) };
}

/** What reconciling an account needs: every entry still open, and one total per day for those already reconciled. */
export function reconcileEntries(database: BudgetDatabase, accountId: string, t: Messages) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const open = db.all<{ id: string; date: string; amount: number; status: "uncleared" | "cleared"; label: string }>(sql`
      select id, date, amount, status, coalesce(nullif(payee_name, ''), nullif(notes, ''), ${t.ledger.newTransactionBtn}) as label
      from ${namedTransactions(t)} where account_id = ${accountId} and status <> 'reconciled' order by date, id`);
    const reconciled = db.select({ date: transactions.date, amount: sum(transactions.amount).mapWith(Number) }).from(transactions)
      .where(and(eq(transactions.accountId, accountId), isNull(transactions.parentTransactionId), eq(transactions.status, "reconciled")))
      .groupBy(transactions.date).all();
    return [
      ...reconciled.map(({ date, amount }) => ({ id: `reconciled:${date}`, date, amount: minorUnits(amount), status: "reconciled" as const, label: "", parentTransactionId: null })),
      ...open.map((entry) => ({ ...entry, parentTransactionId: null })),
    ];
  }).deferred();
}

export type ReconcileEntry = ReturnType<typeof reconcileEntries>[number];
