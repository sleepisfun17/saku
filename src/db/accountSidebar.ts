import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { BudgetDatabase } from ".";
import { accounts, sidebarAccountGroups, utangAccountLinks } from "./schema";

type SidebarAccount = Pick<typeof accounts.$inferSelect, "id" | "name" | "closed" | "sidebarOrder" | "sidebarGroupId">;
type Direction = "up" | "down";
type Placement = { targetId: string | null; after: boolean };
type PickerAccount = Pick<SidebarAccount, "id" | "name" | "closed">;
export type AccountPickerGroup = { id: string; label: string; accounts: PickerAccount[] };

export function sidebarAccountLayout<T extends SidebarAccount>({ db }: BudgetDatabase, accountList: readonly T[]) {
  const groups = db.select().from(sidebarAccountGroups).orderBy(sidebarAccountGroups.sortOrder, sidebarAccountGroups.name).all()
    .map((group) => ({ ...group, accounts: [] as T[] }));
  const byId = new Map(groups.map((group) => [group.id, group.accounts]));
  const ungrouped: T[] = [];
  const visible = accountList.filter(({ closed }) => !closed).sort((left, right) =>
    (left.sidebarOrder ?? Number.MAX_SAFE_INTEGER) - (right.sidebarOrder ?? Number.MAX_SAFE_INTEGER));

  for (const account of visible) {
    const group = account.sidebarGroupId ? byId.get(account.sidebarGroupId) : undefined;
    (group ?? ungrouped).push(account);
  }
  return { groups, ungrouped };
}

export function accountPickerGroups(database: BudgetDatabase, { accountList, includeClosed = false }: {
  accountList?: readonly SidebarAccount[]; includeClosed?: boolean;
} = {}): AccountPickerGroup[] {
  const { db } = database;
  const list = accountList ?? db.select({
    id: accounts.id, name: accounts.name, closed: accounts.closed,
    sidebarOrder: accounts.sidebarOrder, sidebarGroupId: accounts.sidebarGroupId,
  }).from(accounts).orderBy(accounts.sortOrder, accounts.name).all();
  const layout = sidebarAccountLayout(database, list);
  const linkedIds = new Set(db.select({ id: utangAccountLinks.accountId }).from(utangAccountLinks).all().map(({ id }) => id));
  const groups: AccountPickerGroup[] = [];
  const utang: PickerAccount[] = [];

  const add = (id: string, label: string, entries: readonly SidebarAccount[]) => {
    const regular: PickerAccount[] = [];
    const isUtangGroup = label.trim().toLowerCase() === "utang";
    for (const { id: accountId, name, closed } of entries) {
      const destination = isUtangGroup || linkedIds.has(accountId) ? utang : regular;
      destination.push({ id: accountId, name, closed });
    }
    if (regular.length) groups.push({ id, label, accounts: regular });
  };

  for (const group of layout.groups) add(`sidebar:${group.id}`, group.name, group.accounts);
  add("ungrouped", groups.length ? "Ungrouped" : "Accounts", layout.ungrouped);
  if (includeClosed) {
    const closed = list.filter((account) => account.closed).map(({ id, name, closed }) => ({ id, name, closed }));
    if (closed.length) groups.push({ id: "closed", label: "Closed accounts", accounts: closed });
  }
  if (utang.length) groups.push({ id: "utang", label: "Utang", accounts: utang });
  return groups;
}

function shift<T extends { id: string }>(rows: T[], id: string, direction: Direction) {
  const index = rows.findIndex((row) => row.id === id);
  if (index < 0) throw new RangeError("The item you tried to move was not found.");
  const other = index + (direction === "up" ? -1 : 1);
  if (other < 0 || other >= rows.length) return false;
  [rows[index], rows[other]] = [rows[other], rows[index]];
  return true;
}

function place<T extends { id: string }>(rows: T[], item: T, { targetId, after }: Placement) {
  if (targetId === item.id) return false;
  const existing = rows.findIndex(({ id }) => id === item.id);
  if (existing >= 0) rows.splice(existing, 1);
  const index = targetId === null ? rows.length : rows.findIndex(({ id }) => id === targetId);
  if (index < 0) throw new RangeError("The drop target moved. Try again.");
  rows.splice(index + (targetId !== null && after ? 1 : 0), 0, item);
  return true;
}

export function saveSidebarGroup({ db, sqlite }: BudgetDatabase, name: string, id?: string) {
  const label = name.trim();
  if (!label || label.length > 48) throw new RangeError("Enter a group name up to 48 characters.");
  return sqlite.transaction(() => {
    const groups = db.select().from(sidebarAccountGroups).all();
    if (groups.some((group) => group.id !== id && group.name.toLowerCase() === label.toLowerCase())) {
      throw new RangeError("A group already uses that name.");
    }
    if (id) {
      const result = db.update(sidebarAccountGroups).set({ name: label }).where(eq(sidebarAccountGroups.id, id)).run();
      if (!result.changes) throw new RangeError("The account group was not found.");
      return id;
    }
    const groupId = randomUUID();
    const sortOrder = Math.max(-1, ...groups.map((group) => group.sortOrder)) + 1;
    db.insert(sidebarAccountGroups).values({ id: groupId, name: label, sortOrder }).run();
    return groupId;
  }).immediate();
}

export function reorderSidebarGroup({ db, sqlite }: BudgetDatabase, id: string, move: Direction | Placement) {
  sqlite.transaction(() => {
    const groups = db.select().from(sidebarAccountGroups).orderBy(sidebarAccountGroups.sortOrder, sidebarAccountGroups.name).all();
    const group = groups.find((row) => row.id === id);
    if (!group) throw new RangeError("The account group was not found.");
    if (!(typeof move === "string" ? shift(groups, id, move) : place(groups, group, move))) return;
    groups.forEach((group, sortOrder) => db.update(sidebarAccountGroups).set({ sortOrder }).where(eq(sidebarAccountGroups.id, group.id)).run());
  }).immediate();
}

export function changeSidebarAccount(database: BudgetDatabase, id: string,
  change: { groupId: string | null; placement?: Placement } | { direction: Direction }) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const accountList = db.select().from(accounts).orderBy(accounts.sortOrder, accounts.name).all();
    const account = accountList.find((row) => row.id === id && !row.closed);
    if (!account) throw new RangeError("Choose an open account.");
    const { groups, ungrouped } = sidebarAccountLayout(database, accountList);
    const groupId = "groupId" in change ? change.groupId : account.sidebarGroupId;
    const group = groupId ? groups.find((row) => row.id === groupId) : null;
    if (groupId && !group) throw new RangeError("Choose an existing account group.");
    const entries = group?.accounts ?? ungrouped;
    if ("direction" in change) {
      if (!shift(entries, id, change.direction)) return;
    } else {
      if (!change.placement && groupId === account.sidebarGroupId) return;
      if (!place(entries, account, change.placement ?? { targetId: null, after: false })) return;
    }
    entries.forEach((row, sidebarOrder) => db.update(accounts).set({ sidebarGroupId: groupId, sidebarOrder }).where(eq(accounts.id, row.id)).run());
  }).immediate();
}

export function removeSidebarGroup(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const { groups, ungrouped } = sidebarAccountLayout(database, db.select().from(accounts).orderBy(accounts.sortOrder, accounts.name).all());
    const group = groups.find((row) => row.id === id);
    if (!group) throw new RangeError("The account group was not found.");
    db.update(accounts).set({ sidebarGroupId: null }).where(eq(accounts.sidebarGroupId, id)).run();
    db.delete(sidebarAccountGroups).where(eq(sidebarAccountGroups.id, id)).run();
    [...ungrouped, ...group.accounts].forEach((row, sidebarOrder) => db.update(accounts).set({ sidebarOrder }).where(eq(accounts.id, row.id)).run());
  }).immediate();
}
