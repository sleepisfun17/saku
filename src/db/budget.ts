import { and, desc, eq, gte, lte } from "drizzle-orm";
import { assertDate, cycleForDate, generateCycles, localDate, shiftMonth, type PayCycle } from "../domain/cycleEngine";
import { availableToBudget, closeCycle, envelopeBalances, fixedBillDueDate, goalTargetDate, suggestedFunding } from "../domain/envelopeEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accounts, actualAllocations, budgetAllocations, categories, categoryGroups, categoryRuleHistory, categoryRules, payCycles, payees, transactions, utangAccountLinks } from "./schema";
import { UserError, userError } from "../i18n/errors";

type Entry = typeof transactions.$inferSelect;
type BudgetActivity = { kind: "income" | "spending" | "utang"; categoryId?: string };
type DailyCashFlow = { date: string; income: number; spending: number; utang: number; cashChange: number };
type CategoryActivityEntry = Pick<Entry, "id" | "date" | "amount" | "notes" | "parentTransactionId"> & {
  categoryId: string; accountName: string; payeeName: string;
};

export const defaultComparisonCount = 3;
export const maxComparisonCount = 12;
export type CycleAlignment = "ending" | "centered" | "starting";

export class BudgetPeriodUnavailable extends UserError {
  constructor() { super("errors.budget.periodUnavailable"); }
}

export function budgetWorkspace(database: BudgetDatabase, nominalMonth?: string, today?: string,
  { visibleCycleCount = 1, cycleAlignment = "centered" as CycleAlignment, historyLength = 1, includeCalendar = false, includeActivity = false } = {}) {
  if (!Number.isInteger(visibleCycleCount) || visibleCycleCount < 1 || visibleCycleCount > maxComparisonCount) {
    throw userError("errors.budget.cycleCount", { max: maxComparisonCount });
  }
  const cyclesBefore = { ending: visibleCycleCount - 1, centered: Math.floor(visibleCycleCount / 2), starting: 0 }[cycleAlignment];
  const cyclesAfter = visibleCycleCount - cyclesBefore - 1;
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const asOf = assertDate(today ?? localDate(settings.timeZone));
    const currentMonth = db.select({ nominalMonth: payCycles.nominalMonth }).from(payCycles)
      .where(and(lte(payCycles.startDate, asOf), gte(payCycles.endDate, asOf))).get()?.nominalMonth
      ?? cycleForDate(asOf, settings).nominalMonth;
    const selection = nominalMonth ? assertDate(`${nominalMonth}-01`).slice(0, 7) : includeCalendar ? asOf.slice(0, 7) : currentMonth;
    const rules = db.select().from(categoryRules).all();
    const pastRules = db.select().from(categoryRuleHistory).orderBy(categoryRuleHistory.endingBefore).all();
    const earliestTransaction = db.select({ date: transactions.date }).from(transactions).orderBy(transactions.date).get()?.date ?? asOf;
    const latestTransaction = db.select({ date: transactions.date }).from(transactions).orderBy(desc(transactions.date)).get()?.date ?? asOf;
    const earliestStored = db.select({ month: payCycles.nominalMonth }).from(payCycles).orderBy(payCycles.nominalMonth).get()?.month ?? currentMonth;
    const latestStored = db.select({ month: payCycles.nominalMonth }).from(payCycles).orderBy(desc(payCycles.nominalMonth)).get()?.month ?? currentMonth;
    // A repeating goal always has its next due date within one repeat interval of any cycle.
    const repeatSpan = Math.max(0, ...[...rules, ...pastRules].map(({ fundingRepeatMonths }) => fundingRepeatMonths ?? 0));
    const goalEnd = [...rules, ...pastRules].reduce((end, { fundingTargetDate }) => fundingTargetDate && fundingTargetDate.slice(0, 7) > end
      ? fundingTargetDate.slice(0, 7) : end, repeatSpan ? shiftMonth(currentMonth, repeatSpan) : currentMonth);
    const firstMonth = [currentMonth, earliestTransaction.slice(0, 7)].sort()[0];
    const lastMonth = [goalEnd, latestTransaction.slice(0, 7)].sort().at(-1)!;
    const planningStart = shiftMonth(firstMonth, -maxComparisonCount);
    const planningEnd = shiftMonth(lastMonth, maxComparisonCount);
    const navigation = {
      first: [earliestStored, planningStart].sort()[0],
      last: [latestStored, planningEnd].sort().at(-1)!,
    };
    if (selection < navigation.first || selection > navigation.last) {
      throw new BudgetPeriodUnavailable();
    }
    const firstVisibleMonth = shiftMonth([selection, currentMonth].sort()[0], -Math.max(2, historyLength - 1, cyclesBefore));
    const lastVisibleMonth = [shiftMonth(selection > goalEnd ? selection : goalEnd, Math.max(2, cyclesAfter, repeatSpan + 1)), lastMonth].sort().at(-1)!;
    // Leave room for a full comparison at the planning limit. The padding stays anchored to budget data.
    const comparisonStart = [earliestStored, shiftMonth(planningStart, 1 - maxComparisonCount)].sort()[0];
    const comparisonEnd = [latestStored, shiftMonth(planningEnd, maxComparisonCount - 1)].sort().at(-1)!;
    const knownCycles = ensureCycleMonths(database,
      [comparisonStart, firstVisibleMonth].sort().at(-1)!, [comparisonEnd, lastVisibleMonth].sort()[0], {
        firstDate: earliestTransaction < asOf ? earliestTransaction : asOf,
        lastDate: latestTransaction > asOf ? latestTransaction : asOf,
      });
    const allCycles = [...knownCycles.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
    navigation.first = [navigation.first, allCycles[0].nominalMonth].sort()[0];
    navigation.last = [navigation.last, allCycles.at(-1)!.nominalMonth].sort().at(-1)!;
    const active = allCycles.find((cycle) => cycle.startDate <= asOf && asOf <= cycle.endDate)!;
    const selected = nominalMonth || includeCalendar ? knownCycles.get(selection)! : active;
    const selectedIndex = allCycles.findIndex(({ id }) => id === selected.id);
    const firstVisible = Math.max(0, selectedIndex - cyclesBefore);
    const lastVisible = Math.min(allCycles.length - 1, selectedIndex + cyclesAfter);
    const groups = db.select().from(categoryGroups).orderBy(categoryGroups.sortOrder, categoryGroups.name).all();
    const allCategories = db.select().from(categories).orderBy(categories.sortOrder, categories.name).all();
    const expenseCategories = allCategories.filter((category) => !category.isIncome);
    const categoriesById = new Map(allCategories.map((category) => [category.id, category]));
    const rulesByCategory = new Map(rules.map((rule) => [rule.categoryId, rule]));
    const pastByCategory = new Map<string, typeof pastRules>();
    for (const rule of pastRules) {
      const row = pastByCategory.get(rule.categoryId) ?? [];
      row.push(rule);
      pastByCategory.set(rule.categoryId, row);
    }
    const ruleFor = (categoryId: string, startDate: string) =>
      pastByCategory.get(categoryId)?.find(({ endingBefore }) => endingBefore > startDate) ?? rulesByCategory.get(categoryId);
    const accountList = db.select().from(accounts).all();
    const accountById = new Map(accountList.map((account) => [account.id, account]));
    const loanAccounts = new Set(db.select({ accountId: utangAccountLinks.accountId }).from(utangAccountLinks).all().map(({ accountId }) => accountId));
    const payeeById = new Map(db.select().from(payees).all().map((payee) => [payee.id, payee]));
    const ledger = db.select().from(transactions).orderBy(transactions.date, transactions.id).all();
    const entriesById = new Map(ledger.map((entry) => [entry.id, entry]));
    const classify = (entry: Entry, compareActual: boolean): BudgetActivity | null => {
      if (entry.isSplitParent || entry.kind === "opening_balance") return null;
      const transferAccountId = (entry.transferTransactionId && entriesById.get(entry.transferTransactionId)?.accountId)
        || (entry.payeeId && payeeById.get(entry.payeeId)?.transferAccountId);
      if (entry.kind === "transfer" && (!transferAccountId || accountById.get(transferAccountId)?.onBudget)) return null;
      const category = entry.categoryId && categoriesById.get(entry.categoryId);
      if (entry.kind === "utang" || loanAccounts.has(entry.accountId)) return { kind: "utang" };
      if (entry.kind === "transfer" && transferAccountId && loanAccounts.has(transferAccountId)) {
        const importedCategory = entry.externalId ? category : undefined;
        // Keep the imported envelope assignment while reporting the cash movement as Utang in payday views.
        if (!compareActual || !importedCategory) {
          return { kind: "utang", categoryId: importedCategory && !importedCategory.isIncome ? importedCategory.id : undefined };
        }
      }
      if (category && !category.isIncome) return { kind: "spending", categoryId: category.id };
      return { kind: entry.amount < 0 && !category ? "spending" : "income" };
    };
    const allocations = new Map<string, number>();
    const importedByCycle = new Map<number, Map<string, number>>();
    const sourceCarryovers = new Map<string, boolean | null>();
    const cyclesById = new Map(allCycles.map((cycle) => [cycle.id, cycle]));
    const allocationKey = (cycleId: number, categoryId: string) => `${cycleId}/${categoryId}`;
    for (const row of db.select().from(actualAllocations).all()) {
      const key = allocationKey(row.cycleId, row.categoryId);
      const amount = sumMoney([allocations.get(key) ?? 0, row.amount]);
      allocations.set(key, amount);
      if (includeCalendar) {
        const assigned = importedByCycle.get(row.cycleId) ?? new Map<string, number>();
        assigned.set(row.categoryId, amount);
        importedByCycle.set(row.cycleId, assigned);
        const previous = sourceCarryovers.get(key);
        // A merged envelope can have multiple rows for the same month after category mapping.
        if (previous === true || row.sourceCarryover === true) sourceCarryovers.set(key, true);
        else if (previous === null || row.sourceCarryover === null) sourceCarryovers.set(key, null);
        else sourceCarryovers.set(key, false);
      }
    }
    for (const row of db.select().from(budgetAllocations).all()) allocations.set(allocationKey(row.cycleId, row.categoryId), row.amount);

    const activityEntries: CategoryActivityEntry[] = [];
    const spendingByCategory = new Map<string, number>();
    const project = (periods: readonly PayCycle[], firstVisibleIndex: number, compareActual = false) => {
      let entryIndex = 0;
      let opening = new Map<string, number>();
      let onBudgetBalance = 0;
      return periods.map((period, index) => {
        const activity = new Map<string, number>();
        const flow = new Map<string, DailyCashFlow>();
        const storedCycle = knownCycles.get(period.nominalMonth);
        const isSelected = period.nominalMonth === selected.nominalMonth;
        const captureActivity = includeActivity && compareActual === includeCalendar && isSelected;

        while (entryIndex < ledger.length && ledger[entryIndex].date <= period.endDate) {
          const entry = ledger[entryIndex++];
          const account = accountById.get(entry.accountId);
          if (!account?.onBudget) continue;
          if (!entry.parentTransactionId) onBudgetBalance = sumMoney([onBudgetBalance, entry.amount]);
          if (entry.date < period.startDate) continue;
          const point = flow.get(entry.date) ?? { date: entry.date, income: 0, spending: 0, utang: 0, cashChange: 0 };
          if (!entry.parentTransactionId) point.cashChange = sumMoney([point.cashChange, entry.amount]);
          flow.set(entry.date, point);
          const budgetActivity = classify(entry, compareActual);
          if (!budgetActivity) continue;
          const { kind, categoryId } = budgetActivity;
          if (categoryId) {
            activity.set(categoryId, sumMoney([activity.get(categoryId) ?? 0, entry.amount]));
            if (isSelected && !compareActual && kind === "spending") {
              spendingByCategory.set(categoryId, sumMoney([spendingByCategory.get(categoryId) ?? 0, -entry.amount]));
            }
            if (captureActivity) {
              const parent = entry.parentTransactionId ? entriesById.get(entry.parentTransactionId) : undefined;
              const payeeId = entry.payeeId ?? parent?.payeeId;
              const payee = payeeId ? payeeById.get(payeeId) : undefined;
              const counterpart = entry.transferTransactionId ? entriesById.get(entry.transferTransactionId) : undefined;
              const destination = counterpart && accountById.get(counterpart.accountId)?.name;
              activityEntries.push({ id: entry.id, date: entry.date, amount: entry.amount, notes: entry.notes || parent?.notes || "",
                parentTransactionId: entry.parentTransactionId, categoryId, accountName: account.name,
                payeeName: payee?.name || (destination ? `Transfer · ${destination}` : "") });
            }
          }
          point[kind] = sumMoney([point[kind], kind === "spending" ? -entry.amount : entry.amount]);
        }

        // A comparison period uses the allocations of its matching stored cycle.
        const envelopes = envelopeBalances(expenseCategories.map(({ id, actualRolloverThroughCycleId }) => {
          const rule = ruleFor(id, storedCycle?.startDate ?? period.startDate);
          const key = storedCycle && allocationKey(storedCycle.id, id);
          const budgeted = key ? allocations.get(key) ?? 0 : 0;
          const inputs = { categoryId: id, budgeted, activity: activity.get(id) ?? 0 };
          if (compareActual && key && actualRolloverThroughCycleId !== null) {
            const through = cyclesById.get(actualRolloverThroughCycleId)?.nominalMonth;
            const carryover = sourceCarryovers.get(key);
            if (through && period.nominalMonth <= through && carryover !== null) {
              return { ...inputs, rolloverMode: "carry_over" as const, carryOverspending: carryover ?? false };
            }
          }
          return { ...inputs,
            rolloverMode: rule?.rolloverMode ?? "carry_over", sweepTargetId: rule?.sweepTargetId };
        }), opening);
        opening = closeCycle(envelopes).rollover;
        const points = [...flow.values()];
        return { period, envelopes: index >= firstVisibleIndex ? envelopes : [],
          points: isSelected ? points : [], onBudgetBalance, available: availableToBudget(onBudgetBalance, envelopes),
          budgeted: sumMoney(envelopes.map(({ budgeted }) => budgeted)),
          spent: sumMoney(points.map(({ spending }) => spending)), income: sumMoney(points.map(({ income }) => income)),
          utang: sumMoney(points.map(({ utang }) => utang)) };
      });
    };
    const projections = project(allCycles.slice(0, lastVisible + 1), firstVisible);
    const reports = projections.map(({ envelopes, period: _period, points: _points, ...totals }, index) => {
      const cycle = allCycles[index];
      const rows = envelopes.map((entry, categoryIndex) => {
        const rule = ruleFor(entry.categoryId, cycle.startDate);
        return { ...entry, category: expenseCategories[categoryIndex], rule,
          editableRule: rulesByCategory.get(entry.categoryId),
          dueDate: rule?.isFixedBill && rule.dueDay ? fixedBillDueDate(cycle, rule.dueDay) : null,
          goalDate: rule?.fundingGoalType === "target_by_date" && rule.fundingTargetDate
            ? goalTargetDate(rule.fundingTargetDate, rule.fundingRepeatMonths, cycle) : null,
          suggestedFunding: suggestedFunding({ type: rule?.fundingGoalType ?? "none", amount: rule?.fundingGoalAmount,
            targetDate: rule?.fundingTargetDate, repeatMonths: rule?.fundingRepeatMonths }, entry.available, entry.budgeted, cycle, allCycles) };
      });
      return { cycle, rows, ...totals };
    });
    const visibleCalendarMonths = (() => {
      if (!includeCalendar) return [];
      const firstMonth = [allCycles[0].nominalMonth, ledger[0]?.date.slice(0, 7) ?? selection].sort()[0];
      const monthlyPeriods = generateCycles(firstMonth, allCycles[lastVisible].nominalMonth, { paydayDay: 1, weekendRule: "exact" });
      const firstVisibleMonth = monthlyPeriods.findIndex(({ nominalMonth }) => nominalMonth === allCycles[firstVisible].nominalMonth);
      return project(monthlyPeriods, firstVisibleMonth, true).slice(firstVisibleMonth).map(({ period, envelopes, available, budgeted, spent, income }) => ({
        ...period, rows: envelopes, available, budgeted, spent, income,
        imported: importedByCycle.get(knownCycles.get(period.nominalMonth)!.id) ?? new Map<string, number>(),
      }));
    })();
    const calendar = visibleCalendarMonths.find(({ nominalMonth }) => nominalMonth === selected.nominalMonth) ?? null;
    return { ...reports[selectedIndex], calendar, visibleCalendarMonths, groups, activityEntries, spendingByCategory, navigation,
      daily: projections[selectedIndex].points, history: reports.slice(0, selectedIndex + 1),
      visibleCycles: reports.slice(firstVisible, lastVisible + 1), cycles: allCycles, settings, currentMonth: active.nominalMonth, today: asOf };
  }).immediate();
}

export function setAllocation({ db }: BudgetDatabase, cycleId: number, categoryId: string, amount: number) {
  const category = db.select().from(categories).where(eq(categories.id, categoryId)).get();
  if (!category || category.isIncome) throw userError("errors.budget.expenseCategory");
  db.insert(budgetAllocations).values({ cycleId, categoryId, amount: minorUnits(amount) })
    .onConflictDoUpdate({ target: [budgetAllocations.cycleId, budgetAllocations.categoryId], set: { amount } }).run();
}

export function applyBudgetShortcut(database: BudgetDatabase, cycleId: number, method: "copy_previous" | "fund_goals") {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const cycle = db.select().from(payCycles).where(eq(payCycles.id, cycleId)).get();
    if (!cycle) throw userError("errors.cycle.choosePayCycle");
    const budget = budgetWorkspace(database, cycle.nominalMonth, undefined, { visibleCycleCount: defaultComparisonCount });
    const previous = budget.visibleCycles.find(({ cycle: other }) => other.endDate < cycle.startDate);
    const previousAmounts = new Map(previous?.rows.map(({ categoryId, budgeted }) => [categoryId, budgeted]));
    const groups = new Map(budget.groups.map((group, index) => [group.id, { index, hidden: group.hidden }]));
    const rows = budget.rows.filter(({ category }) => !category.hidden && !groups.get(category.groupId)?.hidden)
      .sort((a, b) => (groups.get(a.category.groupId)?.index ?? 0) - (groups.get(b.category.groupId)?.index ?? 0));
    let remaining = Math.max(budget.available, 0);
    for (const row of rows) {
      const additional = method === "copy_previous" ? (row.budgeted === 0 ? Math.max(0, previousAmounts.get(row.categoryId) ?? 0) : 0)
        : Math.min(remaining, row.suggestedFunding);
      if (additional <= 0) continue;
      setAllocation(database, cycleId, row.categoryId, sumMoney([row.budgeted, additional]));
      if (method === "fund_goals") remaining -= additional;
    }
  }).immediate();
}
