import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { reconcileAccount } from "./reconciliation";
import { accounts, contacts, statementMatches, transactions, utangPayments, utangRecords } from "./schema";
import { createUtang, deleteUtang, deleteUtangPayment, logUtangPayment, updateUtang, updateUtangPayment } from "./utang";

let database: BudgetDatabase;
beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  database.db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash" }]).run();
  database.db.insert(contacts).values([{ id: "ana", name: "Ana" }, { id: "budi", name: "Budi" }]).run();
});
afterEach(() => database.sqlite.close());

const loanInput = { contactId: "ana", direction: "lent" as const, title: "Laptop", principal: 10000, date: "2026-11-01", accountId: "bank" };
const loan = () => database.db.select().from(utangRecords).get()!;
const payment = (id: string) => database.db.select().from(utangPayments).where(eq(utangPayments.id, id)).get()!;
const entry = (id: string | null) => database.db.select().from(transactions).where(eq(transactions.id, id!)).get();
const entries = () => database.db.select().from(transactions).all();
const pay = (amount: number, date = "2026-11-10", accountId = "bank") => logUtangPayment(database, { recordId: loan().id, amount, date, accountId });

describe("editing loans", () => {
  it("updates the loan, its balance, and its ledger entry together", () => {
    const { id, transactionId } = createUtang(database, loanInput);
    pay(4000);
    updateUtang(database, { ...loanInput, id, direction: undefined, contactId: "budi", title: " Phone ", principal: 4000, date: "2026-11-05", dueDate: "2026-12-01", notes: "note", accountId: "cash" });
    expect(loan()).toMatchObject({ contactId: "budi", title: "Phone", principalAmount: 4000, remainingAmount: 0, status: "settled",
      createdDate: "2026-11-05", dueDate: "2026-12-01", notes: "note", transactionId });
    expect(entry(transactionId)).toMatchObject({ accountId: "cash", amount: -4000, date: "2026-11-05", notes: "Phone", kind: "utang" });
    updateUtang(database, { ...loanInput, id, principal: 9000 });
    expect(loan()).toMatchObject({ remainingAmount: 5000, status: "partial" });
  });

  it("adds and removes the ledger entry", () => {
    const { id } = createUtang(database, { ...loanInput, accountId: undefined });
    updateUtang(database, { ...loanInput, id });
    expect(entries()).toMatchObject([{ id: loan().transactionId, amount: -10000 }]);
    updateUtang(database, { ...loanInput, id, accountId: "" });
    expect(loan().transactionId).toBeNull();
    expect(entries()).toEqual([]);
  });

  it("changes direction only before the first repayment", () => {
    const { id, transactionId } = createUtang(database, loanInput);
    updateUtang(database, { ...loanInput, id, direction: "borrowed" });
    expect(entry(transactionId)?.amount).toBe(10000);
    pay(1000);
    expect(() => updateUtang(database, { ...loanInput, id })).toThrow(/direction/);
  });

  it("refuses edits that contradict the repayments and changes nothing", () => {
    const { id } = createUtang(database, loanInput);
    pay(4000);
    const before = [loan(), entries()];
    expect(() => updateUtang(database, { ...loanInput, id, principal: 3999 })).toThrow(/already been repaid/);
    expect(() => updateUtang(database, { ...loanInput, id, date: "2026-11-11" })).toThrow(/first repayment/);
    expect(() => updateUtang(database, { ...loanInput, id, dueDate: "2026-10-31" })).toThrow();
    expect(() => updateUtang(database, { ...loanInput, id: "missing" })).toThrow();
    expect([loan(), entries()]).toEqual(before);
  });
});

describe("editing repayments", () => {
  it("recalculates the loan and moves the ledger entry", () => {
    createUtang(database, loanInput);
    const first = pay(4000);
    pay(1000);
    updateUtangPayment(database, { id: first.id, amount: 9000, date: "2026-11-12", accountId: "cash", notes: "Cash" });
    expect(payment(first.id)).toMatchObject({ amount: 9000, date: "2026-11-12", notes: "Cash" });
    expect(loan()).toMatchObject({ remainingAmount: 0, status: "settled" });
    expect(entry(first.transactionId)).toMatchObject({ accountId: "cash", amount: 9000, date: "2026-11-12", notes: "Cash" });
    expect(() => updateUtangPayment(database, { id: first.id, amount: 9001, date: "2026-11-12" })).toThrow();
    expect(() => updateUtangPayment(database, { id: first.id, amount: 1, date: "2026-10-31" })).toThrow();
    expect(loan().remainingAmount).toBe(0);
    updateUtangPayment(database, { id: first.id, amount: 2000, date: "2026-11-12" });
    expect(loan()).toMatchObject({ remainingAmount: 7000, status: "partial" });
    expect(entries()).toHaveLength(2);
  });

  it("gives a deleted repayment's amount back to the loan", () => {
    createUtang(database, loanInput);
    const { id } = pay(10000);
    deleteUtangPayment(database, id);
    expect(loan()).toMatchObject({ remainingAmount: 10000, status: "open" });
    expect(entries()).toHaveLength(1);
  });
});

describe("deleting loans", () => {
  it("removes the repayments and every ledger entry, leaving other loans alone", () => {
    const { id } = createUtang(database, loanInput);
    pay(1000);
    const other = createUtang(database, { ...loanInput, title: "Other" });
    deleteUtang(database, id);
    expect(database.db.select().from(utangRecords).all()).toEqual([other]);
    expect(database.db.select().from(utangPayments).all()).toEqual([]);
    expect(entries().map((row) => row.id)).toEqual([other.transactionId]);
  });

  it("refuses to touch money on a finished statement, but still allows a new title", () => {
    const { id, transactionId } = createUtang(database, loanInput);
    const repaid = pay(1000);
    reconcileAccount(database, { accountId: "bank", date: "2026-11-30", balance: -9000, clearedIds: [transactionId!, repaid.transactionId!] }, "2026-12-01");
    const before = [loan(), payment(repaid.id), entries()];
    expect(() => deleteUtang(database, id)).toThrow();
    expect(() => deleteUtangPayment(database, repaid.id)).toThrow();
    expect(() => updateUtangPayment(database, { id: repaid.id, amount: 2000, date: repaid.date, accountId: "bank" })).toThrow();
    expect(() => updateUtang(database, { ...loanInput, id, accountId: "cash" })).toThrow();
    expect(() => updateUtang(database, { ...loanInput, id, accountId: "" })).toThrow();
    expect([loan(), payment(repaid.id), entries()]).toEqual(before);
    updateUtang(database, { ...loanInput, id, title: "Renamed" });
    expect(entry(transactionId)).toMatchObject({ status: "reconciled", notes: "Renamed" });
  });

  it("refuses to change or delete an entry matched to an imported statement", () => {
    const { id, transactionId } = createUtang(database, loanInput);
    database.db.insert(statementMatches).values({ accountId: "bank", sourceKey: "line-1", transactionId: transactionId! }).run();
    expect(() => deleteUtang(database, id)).toThrow(/match/i);
    expect(() => updateUtang(database, { ...loanInput, id, principal: 5000 })).toThrow(/match/i);
    expect(loan().principalAmount).toBe(10000);
  });

  it("lets a loan keep its entry in an account closed since", () => {
    const { id } = createUtang(database, loanInput);
    database.db.update(accounts).set({ closed: true }).where(eq(accounts.id, "bank")).run();
    updateUtang(database, { ...loanInput, id, title: "Renamed" });
    expect(loan().title).toBe("Renamed");
  });
});
