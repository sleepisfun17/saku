import { eq, isNotNull, max, min } from "drizzle-orm";
import { assertDate, cycleForDate, generateCycles, holidayCountries, holidayRules, localDate, paydayForMonth, shiftDate, shiftMonth, type CycleSettings } from "../domain/cycleEngine";
import { isDateFormat } from "../domain/dateFormat";
import { maxFundingRepeatMonths } from "../domain/envelopeEngine";
import { minorUnits } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accountReconciliations, actualAllocations, budgetAllocations, categories, categoryRuleHistory, categoryRules, cycleSettings, payCycles,
  plannedCashEntries, recurringCashEntries, transactions, utangRecords } from "./schema";
import { userError } from "../i18n/errors";

export function currencyScaleLocked({ db }: BudgetDatabase) {
  return [transactions, budgetAllocations, actualAllocations, utangRecords, plannedCashEntries, recurringCashEntries, accountReconciliations].some((table) => Boolean(db.select().from(table).limit(1).get()))
    || Boolean(db.select().from(categoryRules).where(isNotNull(categoryRules.fundingGoalAmount)).limit(1).get())
    || Boolean(db.select().from(categoryRuleHistory).where(isNotNull(categoryRuleHistory.fundingGoalAmount)).limit(1).get());
}

function rebuildCycleDates({ db }: BudgetDatabase, settings: CycleSettings, today: string) {
  const existing = db.select().from(payCycles).orderBy(payCycles.nominalMonth).all();
  const byMonth = new Map(existing.map((cycle) => [cycle.nominalMonth, cycle]));
  const ledger = db.select({ first: min(transactions.date), last: max(transactions.date) }).from(transactions).get();
  const currentMonth = cycleForDate(today, settings).nominalMonth;
  const boundaryMonths = [currentMonth, shiftMonth(currentMonth, 1)];
  if (existing.length) boundaryMonths.push(existing[0].nominalMonth, existing.at(-1)!.nominalMonth);
  if (ledger?.first) boundaryMonths.push(cycleForDate(ledger.first, settings).nominalMonth);
  if (ledger?.last) boundaryMonths.push(cycleForDate(ledger.last, settings).nominalMonth);
  boundaryMonths.sort();
  const plan = generateCycles(boundaryMonths[0], boundaryMonths.at(-1)!, settings)
    .map((cycle) => ({ cycle, old: byMonth.get(cycle.nominalMonth) }));

  // Vacate shifted start dates first so adjacent cycles and their rule history can exchange dates.
  for (const { cycle, old } of plan) {
    if (!old || old.startDate === cycle.startDate) continue;
    const placeholder = `pending-${old.id}`;
    db.update(payCycles).set({ startDate: placeholder, endDate: placeholder }).where(eq(payCycles.id, old.id)).run();
    db.update(categoryRuleHistory).set({ endingBefore: placeholder }).where(eq(categoryRuleHistory.endingBefore, old.startDate)).run();
  }
  for (const { cycle, old } of plan) {
    if (!old) {
      db.insert(payCycles).values(cycle).run();
      continue;
    }
    if (old.startDate === cycle.startDate && old.endDate === cycle.endDate) continue;
    db.update(payCycles).set({ startDate: cycle.startDate, endDate: cycle.endDate }).where(eq(payCycles.id, old.id)).run();
    if (old.startDate !== cycle.startDate) {
      db.update(categoryRuleHistory).set({ endingBefore: cycle.startDate }).where(eq(categoryRuleHistory.endingBefore, `pending-${old.id}`)).run();
    }
  }
}

type HolidaySettingsFields = "holidays" | "holidayRule" | "holidayCountry" | "publicHolidays" | "dateFormat";
type SettingsInput = Omit<typeof cycleSettings.$inferSelect, "id" | "settingsReviewed" | "setupDismissed" | HolidaySettingsFields> &
  Partial<Pick<typeof cycleSettings.$inferSelect, HolidaySettingsFields>>;

export function saveSettings(database: BudgetDatabase, input: SettingsInput,
  date?: string, cycleScope: "transition" | "all" = "transition") {
  const { db, sqlite } = database;
  const currencySymbol = input.currencySymbol.trim();
  if (!currencySymbol || currencySymbol.length > 8) throw userError("errors.settings.currencySymbol");
  let today: string;
  try { today = localDate(input.timeZone); } catch { throw userError("errors.settings.timeZone"); }
  if (date) today = assertDate(date);
  return sqlite.transaction(() => {
    const existing = readSettings(database);
    const holidayRule = input.holidayRule ?? existing.holidayRule;
    if (!holidayRules.includes(holidayRule)) throw userError("errors.settings.holidayRule");
    const holidayCountry = input.holidayCountry ?? existing.holidayCountry;
    if (!holidayCountries.includes(holidayCountry)) throw userError("errors.settings.holidayCalendar");
    const holidays = [...new Set((input.holidays ?? existing.holidays).map(assertDate))].sort();
    const publicHolidays = holidayCountry === "manual" ? [] : [...new Set((input.publicHolidays ??
      (holidayCountry === existing.holidayCountry ? existing.publicHolidays : [])).map(assertDate))].sort();
    if (holidayCountry !== "manual" && !publicHolidays.length) throw userError("errors.settings.loadHolidays");
    const dateFormat = input.dateFormat ?? existing.dateFormat;
    if (!isDateFormat(dateFormat)) throw userError("errors.settings.dateFormat");
    const values = { ...input, settingsReviewed: true, holidayRule, holidays, holidayCountry, publicHolidays, currencySymbol, dateFormat };
    cycleForDate(today, values);
    const holidayMonths = new Set([...holidays, ...publicHolidays].map((date) => date.slice(0, 7)));
    for (const month of holidayRule === "exact" ? [] : holidayMonths) {
      generateCycles(shiftMonth(month, -2), shiftMonth(month, 1), values);
    }
    if (existing.currencyDecimals !== values.currencyDecimals && currencyScaleLocked(database)) {
      throw userError("errors.settings.setPrecision");
    }
    const update = () => db.update(cycleSettings).set({ ...values, currencySymbol }).where(eq(cycleSettings.id, 1)).run();
    if (cycleScope === "all") {
      rebuildCycleDates(database, values, today);
      return void update();
    }
    if (existing.paydayDay === values.paydayDay && existing.weekendRule === values.weekendRule &&
      existing.holidayRule === holidayRule && existing.holidays.join() === holidays.join() &&
      existing.publicHolidays.join() === publicHolidays.join()) return void update();
    if (!db.select().from(payCycles).limit(1).get()) return void update();
    const month = cycleForDate(today, existing).nominalMonth;
    const byMonth = ensureCycleMonths(database, shiftMonth(month, -2), shiftMonth(month, 3));
    const current = [...byMonth.values()].find(({ startDate, endDate }) => startDate <= today && today <= endDate)!;
    const upcoming = [...byMonth.values()].filter(({ nominalMonth }) => nominalMonth > current.nominalMonth)
      .sort((a, b) => a.nominalMonth.localeCompare(b.nominalMonth));
    const scheduled: string[] = [];
    for (const { nominalMonth } of upcoming) {
      const payday = paydayForMonth(nominalMonth, values);
      const previous = scheduled.at(-1) ?? today;
      scheduled.push(payday > previous ? payday : shiftDate(previous, 1));
    }
    for (const { id } of upcoming) db.update(payCycles).set({ startDate: `pending-${id}`, endDate: `pending-${id}` }).where(eq(payCycles.id, id)).run();
    db.update(payCycles).set({ endDate: shiftDate(scheduled[0], -1) }).where(eq(payCycles.id, current.id)).run();
    upcoming.forEach((cycle, index) => {
      const next = scheduled[index + 1] ?? paydayForMonth(shiftMonth(cycle.nominalMonth, 1), values);
      db.update(payCycles).set({ startDate: scheduled[index], endDate: shiftDate(next, -1) }).where(eq(payCycles.id, cycle.id)).run();
    });
    update();
  }).immediate();
}

export function saveCategoryRule(database: BudgetDatabase, input: typeof categoryRules.$inferSelect, date?: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const category = db.select().from(categories).where(eq(categories.id, input.categoryId)).get();
    if (!category || category.isIncome) throw userError("errors.budget.expenseCategory");
    if (input.sweepTargetId) {
      const target = db.select().from(categories).where(eq(categories.id, input.sweepTargetId)).get();
      if (!target || target.isIncome || target.id === category.id) throw userError("errors.budget.otherSweepCategory");
    }
    if (input.fundingGoalAmount !== null) minorUnits(input.fundingGoalAmount);
    if (input.fundingTargetDate) assertDate(input.fundingTargetDate);
    if (input.fundingRepeatMonths != null && (input.fundingGoalType !== "target_by_date" || !Number.isInteger(input.fundingRepeatMonths)
      || input.fundingRepeatMonths < 1 || input.fundingRepeatMonths > maxFundingRepeatMonths)) {
      throw userError("errors.budget.goalRepeat", { max: maxFundingRepeatMonths });
    }
    const settings = readSettings(database);
    const today = date ?? localDate(settings.timeZone);
    const month = cycleForDate(today, settings).nominalMonth;
    const known = ensureCycleMonths(database, shiftMonth(month, -1), shiftMonth(month, 1));
    const active = [...known.values()].find(({ startDate, endDate }) => startDate <= today && today <= endDate)!;
    const previous = db.select().from(categoryRules).where(eq(categoryRules.categoryId, input.categoryId)).get() ?? {
      categoryId: input.categoryId, rolloverMode: "carry_over" as const, sweepTargetId: null,
      fundingGoalType: "none" as const, fundingGoalAmount: null, fundingTargetDate: null, fundingRepeatMonths: null, isFixedBill: false, dueDay: null,
    };
    // An unchanged rule leaves no history, which would stop the category from being deleted.
    if ((Object.keys(previous) as (keyof typeof previous)[]).every((key) => previous[key] === input[key])) return;
    db.insert(categoryRuleHistory).values({ ...previous, endingBefore: active.startDate }).onConflictDoNothing().run();
    db.insert(categoryRules).values(input).onConflictDoUpdate({ target: categoryRules.categoryId, set: input }).run();
  }).immediate();
}
