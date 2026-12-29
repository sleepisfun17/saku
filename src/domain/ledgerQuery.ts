export const ledgerPageSize = 35;
export const ledgerSorts = ["date", "payeeName", "notes", "accountName", "categoryName", "payment", "deposit", "status"] as const;
export type LedgerSort = (typeof ledgerSorts)[number];
const statuses = ["uncleared", "cleared", "reconciled"] as const;

/** Which transactions the page shows. An empty text means no filter. */
export type LedgerQuery = {
  account: string; search: string; status: "" | (typeof statuses)[number];
  /** A category id, `uncategorizedFilter` or `splitFilter`. */
  category: string;
  /** A payee name in lowercase, or `transfersFilter`. */
  payee: string;
  sort: LedgerSort; descending: boolean; page: number;
};

export const uncategorizedFilter = "__uncategorized__";
export const splitFilter = "__split__";
export const transfersFilter = "__transfers__";

export const defaultLedgerQuery: LedgerQuery = {
  account: "", search: "", status: "", category: "", payee: "", sort: "date", descending: true, page: 1,
};

type Parameters = Record<string, string | string[] | undefined>;

export function readLedgerQuery(parameters: Parameters): LedgerQuery {
  const text = (name: string) => { const value = parameters[name]; return typeof value === "string" ? value : ""; };
  const page = Number(text("page"));
  return {
    account: text("account"), search: text("q").trim(), category: text("category"), payee: text("payee"),
    status: statuses.find((status) => status === text("status")) ?? "",
    sort: ledgerSorts.find((sort) => sort === text("sort")) ?? "date",
    descending: text("order") !== "asc",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function ledgerHref(query: LedgerQuery) {
  const parameters = new URLSearchParams();
  if (query.account) parameters.set("account", query.account);
  if (query.search) parameters.set("q", query.search);
  if (query.status) parameters.set("status", query.status);
  if (query.category) parameters.set("category", query.category);
  if (query.payee) parameters.set("payee", query.payee);
  if (query.sort !== "date") parameters.set("sort", query.sort);
  if (!query.descending) parameters.set("order", "asc");
  if (query.page > 1) parameters.set("page", String(query.page));
  return parameters.size ? `/ledger?${parameters}` : "/ledger";
}
