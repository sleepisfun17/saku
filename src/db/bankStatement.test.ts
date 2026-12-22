import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { commitStatement, previewStatement } from "./bankStatement";
import { accounts, cycleSettings, statementMatches, transactions } from "./schema";

const header = "Date,Amount,Payee,Memo";
const payment = "2026-11-24,-550,Market,Groceries";

function withBankAccount(run: (database: BudgetDatabase) => void) {
  const database = openBudgetDatabase(":memory:");
  try {
    database.db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
    run(database);
  } finally { database.sqlite.close(); }
}

describe("statement amounts", () => {
  const amounts = (database: BudgetDatabase, ...values: string[]) =>
    previewStatement(database, "bank", ["Date,Amount", ...values.map((value) => `2026-11-24,"${value}"`)].join("\n")).rows.map(({ amount }) => amount);

  it("reads dot-grouped rupiah as thousands", () => withBankAccount((database) => {
    database.db.update(cycleSettings).set({ currencySymbol: "Rp", currencyDecimals: 0 }).run();
    expect(amounts(database, "3.000", "-25.500", "(1.000.000)", "1.000.000,00", "3,000", "3000.00", "3000"))
      .toEqual([3000, -25_500, -1_000_000, 1_000_000, 3000, 3000, 3000]);
    database.db.update(cycleSettings).set({ currencyDecimals: 2 }).run();
    expect(amounts(database, "3.000", "3.000,50", "12,50", "12.50")).toEqual([300_000, 300_050, 1250, 1250]);
  }));

  it("refuses an ambiguous 3.000 in other currencies", () => withBankAccount((database) => {
    expect(() => amounts(database, "3.000")).toThrow(/decimal places/);
    expect(amounts(database, "3,000", "3000.00", "1234.000", "0.000")).toEqual([3000, 3000, 1234, 0]);
  }));
});

describe("statement retry and overlap review", () => {
  it("counts identical rows separately and resumes a partial import of the same file", () => withBankAccount((database) => {
    const input = [header, payment, payment].join("\n");
    const first = previewStatement(database, "bank", input);
    expect(first.rows.map(({ suggested }) => suggested)).toEqual(["new", "new"]);
    expect(first.rows[0].key).not.toEqual(first.rows[1].key);
    expect(commitStatement(database, "bank", input, first.token, { [first.rows[0].key]: "skip" }))
      .toEqual({ added: 1, matched: 0, skipped: 1 });

    const partial = previewStatement(database, "bank", input);
    expect(partial.rows.map(({ suggested }) => suggested)).toEqual(["new", "imported"]);
    expect(commitStatement(database, "bank", input, partial.token, {})).toEqual({ added: 1, matched: 0, skipped: 1 });

    const finished = previewStatement(database, "bank", input);
    expect(finished.rows.map(({ suggested }) => suggested)).toEqual(["imported", "imported"]);
    expect(commitStatement(database, "bank", input, finished.token, { [finished.rows[0].key]: "new" }))
      .toEqual({ added: 0, matched: 0, skipped: 2 });
    expect(database.db.select().from(transactions).all().map(({ amount }) => amount)).toEqual([-550, -550]);
  }));

  it("makes identical rows from another file reviewable and defaults them to skip", () => withBankAccount((database) => {
    const input = [header, payment].join("\n");
    const first = previewStatement(database, "bank", input);
    commitStatement(database, "bank", input, first.token, {});

    const nextInput = [header, payment, "2026-11-25,1000,Salary,"].join("\n");
    const next = previewStatement(database, "bank", nextInput);
    expect(next.rows.map(({ suggested }) => suggested)).toEqual(["skip", "new"]);
    expect(commitStatement(database, "bank", nextInput, next.token, {})).toEqual({ added: 1, matched: 0, skipped: 1 });

    const review = previewStatement(database, "bank", nextInput);
    expect(review.rows.map(({ suggested }) => suggested)).toEqual(["skip", "imported"]);
    expect(commitStatement(database, "bank", nextInput, review.token, { [review.rows[0].key]: "new" }))
      .toEqual({ added: 1, matched: 0, skipped: 1 });
    expect(previewStatement(database, "bank", nextInput).rows.map(({ suggested }) => suggested)).toEqual(["imported", "imported"]);
    expect(database.db.select().from(transactions).all()).toHaveLength(3);
  }));

  it("keeps older ID-less matches reviewable without counting them as exact file retries", () => withBankAccount((database) => {
    const { db } = database;
    const oldFingerprint = createHash("sha256").update(JSON.stringify(["2026-11-24", -550, "market", "groceries"])).digest("hex");
    db.insert(transactions).values({ id: "older", accountId: "bank", date: "2026-11-24", amount: -550, status: "cleared" }).run();
    db.insert(statementMatches).values({ accountId: "bank", sourceKey: `row:${oldFingerprint}:2`, transactionId: "older" }).run();

    const input = [header, payment].join("\n");
    const preview = previewStatement(database, "bank", input);
    expect(preview.rows[0]).toMatchObject({ suggested: "skip", candidates: [] });
    expect(commitStatement(database, "bank", input, preview.token, { [preview.rows[0].key]: "new" }))
      .toEqual({ added: 1, matched: 0, skipped: 0 });
    expect(db.select().from(statementMatches).all()).toHaveLength(2);
  }));

  it("keeps bank-issued transaction IDs conclusive across files for the same account", () => withBankAccount((database) => {
    const input = [`${header},ID`, `${payment},abc`].join("\n");
    const first = previewStatement(database, "bank", input);
    commitStatement(database, "bank", input, first.token, {});

    const nextInput = `${input}\n2026-11-25,1000,Salary,,def`;
    const next = previewStatement(database, "bank", nextInput);
    expect(next.rows[0].key).toBe(first.rows[0].key);
    expect(next.rows.map(({ suggested }) => suggested)).toEqual(["imported", "new"]);

    database.db.insert(accounts).values({ id: "other", name: "Other", type: "checking" }).run();
    expect(previewStatement(database, "other", input).rows[0].suggested).toBe("new");
  }));
});
