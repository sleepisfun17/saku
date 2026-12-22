import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { resolveRecurringCash, saveRecurringCash, scheduledOccurrences } from "./recurrence";
import { accounts, transactions } from "./schema";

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
});
