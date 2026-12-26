/**
 * Fills a new database with one of the made-up households in homes.ts. Run through record.mjs, which sets the clock.
 * Usage: node --require ./promo/clock.cjs --import tsx promo/seed.ts <new database> <household>
 */
import { existsSync } from "node:fs";
import { ensureCycleMonths, openBudgetDatabase, readSettings } from "../src/db";
import { saveCashPlan } from "../src/db/cashForecast";
import { saveLedgerEntry } from "../src/db/ledger";
import { resolveRecurringCash, saveRecurringCash } from "../src/db/recurrence";
import { accounts, budgetAllocations, categories, categoryGroups, categoryRules, contacts, cycleSettings, payeeRules, payees, transactions } from "../src/db/schema";
import { createUtang, logUtangPayment } from "../src/db/utang";
import { cycleForDate, localDate, shiftDate, shiftMonth } from "../src/domain/cycleEngine";
import { loadPublicHolidays } from "../src/domain/publicHolidays";
import { households } from "./homes";

const [file, name] = process.argv.slice(2);
if (!file) throw new Error("Give the path of a new database file.");
if (existsSync(file)) throw new Error(`${file} already exists. The sample household only goes into a new file.`);
if (!Object.hasOwn(households, name)) throw new Error(`Choose a household: ${Object.keys(households).join(", ")}.`);
const { home, payday: atPayday = false, leaveEmpty = [], unbudgeted } = households[name];
const { groups, step } = home;

let seed = 20_261_225;
const random = () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
  return seed / 4_294_967_296;
};
const between = (low: number, high: number) => (low === high ? low : Math.round((low + random() * (high - low)) / step) * step);

const database = openBudgetDatabase(file);
const { db, sqlite } = database;
const { country, ...ownSettings } = home.settings;
db.update(cycleSettings).set({
  paydayDay: 25, weekendRule: "previous_friday", settingsReviewed: true, setupDismissed: true, ...ownSettings,
  ...(country && { holidayRule: "previous_business_day" as const, holidayCountry: country, publicHolidays: (await loadPublicHolidays(country)).dates }),
}).run();
const settings = readSettings(database);
const today = localDate(settings.timeZone);
const month = cycleForDate(today, settings).nominalMonth;
const firstMonth = shiftMonth(month, -26);
const cycles = [...ensureCycleMonths(database, firstMonth, shiftMonth(month, 1)).values()]
  .filter(({ startDate }) => startDate <= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
const current = cycles.at(-1)!;

const [incomeGroup, salaryName, employer] = home.income;
db.insert(accounts).values([
  { id: "bank", name: home.accounts.bank, type: "checking" },
  { id: "savings", name: home.accounts.savings, type: "savings", sortOrder: 1 },
  { id: "wallet", name: home.accounts.wallet, type: "e_wallet", sortOrder: 2 },
  { id: "cash", name: home.accounts.cash, type: "cash", sortOrder: 3 },
]).run();
db.insert(categoryGroups).values([
  ...groups.map(([id, name], sortOrder) => ({ id, name, sortOrder })),
  { id: "income", name: incomeGroup, isIncome: true, sortOrder: 9 },
]).run();
db.insert(categories).values([
  ...groups.flatMap(([groupId, , items]) => items.map(([id, name], sortOrder) => ({ id, groupId, name, sortOrder }))),
  { id: "salary", groupId: "income", name: salaryName, isIncome: true },
]).run();
db.insert(categoryRules).values(home.rules.map(({ categoryId, type, amount, dueDay }) =>
  ({ categoryId, fundingGoalType: type, fundingGoalAmount: amount, ...(dueDay && { isFixedBill: true, dueDay }) }))).run();
db.insert(payees).values([...home.payees.map(([name]) => ({ id: name, name })), { id: employer, name: employer }]).run();
db.insert(payeeRules).values(home.payees.slice(1).map(([payeeId, categoryId]) => ({ payeeId, categoryId }))).run();

db.insert(transactions).values({ id: "opening", accountId: "bank", date: cycles[0]!.startDate, amount: home.opening + (atPayday ? 0 : home.lent), kind: "opening_balance", status: "cleared" }).run();

const spend = (date: string, amount: number, payeeName: string, categoryId: string, accountId = "bank") => {
  if (date > today) return;
  saveLedgerEntry(database, { accountId, date, amount: -amount, payeeName, categoryId, notes: "", status: date < shiftDate(today, -3) ? "cleared" : "uncleared" });
};
const topUp = (date: string, accountId: string, amount: number) => {
  if (date > today) return;
  saveLedgerEntry(database, { accountId: "bank", date, amount: -amount, transferAccountId: accountId, payeeName: "", categoryId: null, notes: "", status: "cleared" });
};
/** This year's bills are a little higher than last year's. */
const billOn = (date: string, amount: number | number[]) =>
  (typeof amount === "number" ? amount : Math.round(amount[Number(date.slice(5, 7)) - 1]! * (date < "2026-01-01" ? 0.95 : 1)));

const planned = groups.flatMap(([groupId, , items]) => items.map(([id, , amount]) => ({ id, groupId, amount })));
const usual = (id: string) => planned.find((item) => item.id === id)!.amount;
/** What an envelope gets in a pay cycle before anything is spent. */
const allocation = (id: string, cycle: (typeof cycles)[number]) => {
  const paused = home.pauses?.months.includes(cycle.nominalMonth.slice(5)) ? home.pauses.categoryId : null;
  if (id === paused) return 0;
  return usual(id) + (id === home.spareTo ? (paused ? usual(paused) : 0) + (cycle === cycles[0] ? home.opening : 0) : 0);
};

const scheduleStart = shiftMonth(month, -1);
for (const cycle of cycles) {
  const isCurrent = cycle === current;
  const amounts = planned.filter(({ id }) => !(isCurrent && leaveEmpty.includes(id)))
    .map(({ id }) => ({ cycleId: cycle.id, categoryId: id, amount: allocation(id, cycle) }));
  db.insert(budgetAllocations).values(amounts).run();
  saveLedgerEntry(database, { accountId: "bank", date: cycle.startDate, amount: home.salary, payeeName: employer, categoryId: "salary", notes: "", status: "cleared" });
  if (atPayday && isCurrent) continue;

  for (const [accountId, amount] of home.topUps) topUp(shiftDate(cycle.startDate, 1), accountId, amount);
  for (const { days, from, to, payees: [even, odd = even], categoryId, accountId } of home.spending) {
    for (const day of days) spend(shiftDate(cycle.startDate, day), between(from, to), day % 2 ? odd : even, categoryId, accountId);
  }
  for (const { month: inMonth, day, amount, payee, categoryId, notNow } of home.yearly) {
    if (cycle.nominalMonth.endsWith(`-${inMonth}`) && !(notNow && isCurrent)) spend(shiftDate(cycle.startDate, day), amount, payee, categoryId);
  }
}

const setAmount = sqlite.prepare("update budget_allocations set amount = ? where cycle_id = ? and category_id = ?");
const spentIn = sqlite.prepare("select coalesce(sum(-amount), 0) from transactions where category_id = ? and date between ? and ?").pluck();
const settleDays = (cycle: (typeof cycles)[number]) => {
  let spare = 0;
  for (const { id } of planned.filter(({ id, groupId }) => home.spareFrom.includes(groupId) || home.spareFrom.includes(id))) {
    const spent = Number(spentIn.get(id, cycle.startDate, cycle.endDate));
    setAmount.run(spent, cycle.id, id);
    spare += allocation(id, cycle) - spent;
  }
  setAmount.run(allocation(home.spareTo, cycle) + spare, cycle.id, home.spareTo);
};

/** Bills before the schedules start are plain transactions, which is what "Fill from past bills" reads. */
for (const { title, day, categoryId, amount, every = 1, monthly } of home.bills) {
  const dateIn = (value: string) => `${value}-${String(day).padStart(2, "0")}`;
  const months = Array.from({ length: 30 }, (_, index) => shiftMonth(scheduleStart, index - 27)).filter((value) => Number(value.slice(5)) % every === 0);
  const start = dateIn(months.find((value) => value >= scheduleStart)!);
  const id = saveRecurringCash(database, {
    accountId: "bank", title, startDate: start, endDate: null, interval: every === 2 ? "bimonthly" : "monthly",
    amount: -Math.round(billOn(start, amount) / (step * 10)) * step * 10, categoryId,
    ...(monthly && typeof amount !== "number" && { monthAmounts: Object.fromEntries(amount.map((value, index) => [index + 1, -Math.ceil(value / (step * 50)) * step * 50])) }),
  });
  for (const date of months.map(dateIn)) {
    if (date < cycles[0]!.startDate || date > today) continue;
    if (date < start) spend(date, billOn(date, amount), title, categoryId);
    else resolveRecurringCash(database, id, date, date, billOn(date, amount));
  }
}
cycles.slice(0, -1).forEach(settleDays);
if (unbudgeted) setAmount.run(allocation(unbudgeted[0], current) - unbudgeted[1], current.id, unbudgeted[0]);

for (const { title, day, inDays, amount, categoryId } of home.plans) {
  saveCashPlan(database, { accountId: "bank", title, dueDate: inDays ? shiftDate(today, day) : `${today.slice(0, 7)}-${day}`, dueDateEnd: null, amount: -amount, categoryId });
}

const { loans } = home;
db.insert(contacts).values([{ id: "lent", name: loans.lentTo }, { id: "borrowed", name: loans.borrowedFrom }]).run();
if (!atPayday) {
  const loan = createUtang(database, { contactId: "lent", direction: "lent", title: loans.lentFor, principal: loans.lent, date: shiftDate(today, -12), dueDate: shiftDate(today, 20), accountId: "bank" });
  logUtangPayment(database, { recordId: loan.id, amount: loans.repaid, date: shiftDate(today, -2), accountId: "bank" });
  createUtang(database, { contactId: "borrowed", direction: "borrowed", title: loans.borrowedFor, principal: loans.borrowed, date: shiftDate(today, -4) });
}

// Everything older than a few days has reached the bank.
sqlite.prepare("update transactions set status = 'cleared' where date < ?").run(shiftDate(today, -3));

const broken = sqlite.pragma("foreign_key_check") as unknown[];
sqlite.close();
if (broken.length) throw new Error("The sample household has broken links between tables.");
console.log(`Sample household "${name}" for ${today} created.`);
