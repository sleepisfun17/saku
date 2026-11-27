import { cycleForDate, localDate, shiftDate, shiftMonth } from "../domain/cycleEngine";
import { ensureCycleMonths, openBudgetDatabase, readSettings } from ".";
import { accounts, budgetAllocations, categories, categoryGroups, categoryRules, contacts, payeeRules, payees, transactions } from "./schema";
import { createUtang, logUtangPayment } from "./utang";

const database = openBudgetDatabase();
const { db, sqlite } = database;

try {
  const seeded = sqlite.transaction(() => {
    if ([accounts, categoryGroups, contacts].some((table) => Boolean(db.select().from(table).limit(1).get()))) return false;
    const settings = readSettings(database);
    const today = localDate(settings.timeZone);
    const month = cycleForDate(today, settings).nominalMonth;
    const cycles = ensureCycleMonths(database, shiftMonth(month, -1), shiftMonth(month, 2));
    const current = [...cycles.values()].find(({ startDate, endDate }) => startDate <= today && today <= endDate)!;
    const scale = 10 ** settings.currencyDecimals;
    db.insert(accounts).values([
      { id: "checking", name: "Main checking", type: "checking" },
      { id: "cash", name: "Cash wallet", type: "cash", sortOrder: 1 },
      { id: "savings", name: "Long-term savings", type: "savings", onBudget: false, sortOrder: 2 },
    ]).run();
    db.insert(categoryGroups).values([
      { id: "essentials", name: "Essentials" }, { id: "everyday", name: "Everyday", sortOrder: 1 },
      { id: "future", name: "Future plans", sortOrder: 2 }, { id: "income", name: "Income", isIncome: true, sortOrder: 3 },
    ]).run();
    db.insert(categories).values([
      { id: "rent", groupId: "essentials", name: "Rent" },
      { id: "utilities", groupId: "essentials", name: "Utilities", sortOrder: 1 },
      { id: "groceries", groupId: "essentials", name: "Groceries", sortOrder: 2 },
      { id: "transport", groupId: "everyday", name: "Transport" },
      { id: "dining", groupId: "everyday", name: "Eating out", sortOrder: 1 },
      { id: "fun", groupId: "everyday", name: "Fun money", sortOrder: 2 },
      { id: "emergency", groupId: "future", name: "Emergency fund" },
      { id: "travel", groupId: "future", name: "Travel", sortOrder: 1 },
      { id: "salary", groupId: "income", name: "Salary", isIncome: true },
    ]).run();
    db.insert(categoryRules).values([
      { categoryId: "rent", rolloverMode: "reset_zero", fundingGoalType: "fixed_per_cycle", fundingGoalAmount: 85000 * scale, isFixedBill: true, dueDay: 27 },
      { categoryId: "utilities", rolloverMode: "reset_zero", fundingGoalType: "fixed_per_cycle", fundingGoalAmount: 15000 * scale, isFixedBill: true, dueDay: 5 },
      { categoryId: "dining", rolloverMode: "reset_zero" },
      { categoryId: "fun", rolloverMode: "sweep_to_category", sweepTargetId: "emergency" },
      { categoryId: "emergency", fundingGoalType: "cap_max", fundingGoalAmount: 300000 * scale },
    ]).run();
    db.insert(payees).values([
      { id: "employer", name: "Employer" }, { id: "market", name: "Neighborhood market" },
      { id: "landlord", name: "Landlord" }, { id: "cafe", name: "Coffee shop" },
    ]).run();
    db.insert(payeeRules).values([{ payeeId: "market", categoryId: "groceries" }, { payeeId: "cafe", categoryId: "dining" }]).run();
    const budgets = { rent: 85000, utilities: 15000, groceries: 34000, transport: 9000, dining: 10000, fun: 7500, emergency: 22000, travel: 18000 };
    db.insert(budgetAllocations).values(Object.entries(budgets).map(([categoryId, amount]) => ({
      cycleId: current.id, categoryId, amount: amount * scale,
    }))).run();
    db.insert(transactions).values([
      { id: "demo-opening", accountId: "checking", date: shiftDate(current.startDate, -3), amount: 42000 * scale, kind: "opening_balance", status: "reconciled" },
      { id: "demo-salary", accountId: "checking", date: current.startDate, amount: 265000 * scale, payeeId: "employer", categoryId: "salary", status: "cleared" },
      { id: "demo-rent", accountId: "checking", date: current.startDate, amount: -85000 * scale, payeeId: "landlord", categoryId: "rent", status: "cleared" },
      { id: "demo-market", accountId: "checking", date: today, amount: -4200 * scale, payeeId: "market", categoryId: "groceries" },
      { id: "demo-cafe", accountId: "cash", date: today, amount: -1150 * scale, payeeId: "cafe", categoryId: "dining" },
    ]).run();
    db.insert(contacts).values([{ id: "mia", name: "Mia Tanaka" }, { id: "rafi", name: "Rafi Pratama" }]).run();
    const loan = createUtang(database, { contactId: "mia", direction: "lent", title: "Weekend trip tickets",
      principal: 12000 * scale, date: current.startDate, dueDate: shiftDate(current.endDate, 7), accountId: "checking" });
    logUtangPayment(database, { recordId: loan.id, amount: 4000 * scale, date: today, accountId: "checking" });
    createUtang(database, { contactId: "rafi", direction: "borrowed", title: "Dinner reservation", principal: 5500 * scale, date: today });
    return true;
  }).immediate();
  console.log(seeded ? "Sample cycles, accounts, envelopes, and loans created." : "Seed skipped because this database already has budget data.");
} finally {
  sqlite.close();
}
