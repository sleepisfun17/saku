import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { deleteRecurringCash, resolveRecurringCash, saveRecurringCash, scheduledOccurrences } from "./recurrence";
import { accounts, recurringCashEntries, recurringCashResolutions, transactions } from "./schema";

describe("recurring occurrences", () => {
  it("records and skips dates that move back across a month boundary", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      database.db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
      const save = (title: string) => saveRecurringCash(database, { accountId: "bank", title, startDate: "2026-08-01", endDate: null,
        interval: "monthly", amount: -100, categoryId: null, businessDayRule: "previous_business_day" });
      const rent = save("Rent");
      const gym = save("Gym");
      // 2026-08-01 is a Saturday.
      expect(scheduledOccurrences(database, "bank", "2026-08-15").occurrences.map(({ dueDate }) => dueDate)).toEqual(["2026-07-31", "2026-07-31"]);
      resolveRecurringCash(database, rent, "2026-07-31", "2026-07-31");
      resolveRecurringCash(database, gym, "2026-07-31");
      expect(scheduledOccurrences(database, "bank", "2026-08-15").occurrences).toEqual([]);
      expect(database.db.select().from(transactions).all()).toMatchObject([{ date: "2026-07-31", amount: -100 }]);
    } finally { database.sqlite.close(); }
  });

  it("deletes a schedule but keeps what it recorded and the other schedules", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const { db } = database;
      db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
      const [rent, gym] = ["Rent", "Gym"].map((title) => saveRecurringCash(database, { accountId: "bank", title, startDate: "2026-08-03",
        endDate: null, interval: "monthly", amount: -100, categoryId: null }));
      for (const id of [rent, gym]) resolveRecurringCash(database, id, "2026-08-03", "2026-08-03");
      deleteRecurringCash(database, rent);
      expect(db.select().from(recurringCashEntries).all().map(({ id }) => id)).toEqual([gym]);
      expect(db.select().from(recurringCashResolutions).all().map(({ scheduleId }) => scheduleId)).toEqual([gym]);
      expect(db.select().from(transactions).all()).toHaveLength(2);
      expect(() => deleteRecurringCash(database, rent)).toThrow(/could not be found/);
    } finally { database.sqlite.close(); }
  });
});
