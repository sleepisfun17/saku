import { eq } from "drizzle-orm";
import { assertDate, cycleForDate, localDate, shiftDate, shiftMonth } from "../domain/cycleEngine";
import { availableToBudget, closeCycle, envelopeBalances, fixedBillDueDate, suggestedFunding } from "../domain/envelopeEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accounts, actualAllocations, budgetAllocations, categories, categoryGroups, categoryRuleHistory, categoryRules, payCycles, payees, transactions, utangAccountLinks } from "./schema";

type Entry = typeof transactions.$inferSelect;
type BudgetActivity = { kind: "income" | "spending" | "utang"; categoryId?: string };

export function budgetWorkspace(database: BudgetDatabase, nominalMonth?: string, today?: string,
  { includeAdjacent = false, historyLength = 1, includeCalendar = false } = {}) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const asOf = assertDate(today ?? localDate(settings.timeZone));
    const currentMonth = cycleForDate(asOf, settings).nominalMonth;
    const selection = nominalMonth ? assertDate(`${nominalMonth}-01`).slice(0, 7) : includeCalendar ? asOf.slice(0, 7) : currentMonth;
    const rules = db.select().from(categoryRules).all();
    const pastRules = db.select().from(categoryRuleHistory).orderBy(categoryRuleHistory.endingBefore).all();
    const goalEnd = [...rules, ...pastRules].reduce((end, rule) => rule.fundingTargetDate && rule.fundingTargetDate.slice(0, 7) > end
      ? rule.fundingTargetDate.slice(0, 7) : end, selection);
    const knownCycles = ensureCycleMonths(database, shiftMonth([selection, currentMonth].sort()[0], -Math.max(2, historyLength - 1)),
      shiftMonth([selection, currentMonth, goalEnd].sort().at(-1)!, 2));
    const allCycles = [...knownCycles.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const active = allCycles.find((cycle) => cycle.startDate <= asOf && asOf <= cycle.endDate)!;
    const selected = nominalMonth || includeCalendar ? knownCycles.get(selection)! : active;
    const selectedIndex = allCycles.findIndex(({ id }) => id === selected.id);
    const firstVisible = includeAdjacent ? Math.max(0, selectedIndex - 1) : selectedIndex;
    const lastVisible = includeAdjacent ? Math.min(allCycles.length - 1, selectedIndex + 1) : selectedIndex;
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
    const classify = (entry: Entry): BudgetActivity | null => {
      if (entry.isSplitParent || entry.kind === "opening_balance") return null;
      const transferAccountId = (entry.transferTransactionId && entriesById.get(entry.transferTransactionId)?.accountId)
        || (entry.payeeId && payeeById.get(entry.payeeId)?.transferAccountId);
      if (entry.kind === "transfer" && (!transferAccountId || accountById.get(transferAccountId)?.onBudget)) return null;
      if (entry.kind === "utang" || loanAccounts.has(entry.accountId) ||
        (entry.kind === "transfer" && transferAccountId && loanAccounts.has(transferAccountId))) return { kind: "utang" };
      const category = entry.categoryId && categoriesById.get(entry.categoryId);
      if (category && !category.isIncome) return { kind: "spending", categoryId: category.id };
      return { kind: entry.amount < 0 && !category ? "spending" : "income" };
    };
    const calendar = includeCalendar ? {
      nominalMonth: selection, startDate: `${selection}-01`, endDate: shiftDate(`${shiftMonth(selection, 1)}-01`, -1),
      imported: new Map<string, number>(), activity: new Map<string, number>(),
    } : null;
    if (calendar) {
      for (const entry of ledger) {
        if (entry.date < calendar.startDate || entry.date > calendar.endDate || !accountById.get(entry.accountId)?.onBudget) continue;
        const categoryId = classify(entry)?.categoryId;
        if (categoryId) calendar.activity.set(categoryId, sumMoney([calendar.activity.get(categoryId) ?? 0, entry.amount]));
      }
    }
    const allocations = new Map<string, number>();
    const allocationKey = (cycleId: number, categoryId: string) => `${cycleId}/${categoryId}`;
    for (const row of db.select().from(actualAllocations).all()) {
      const key = allocationKey(row.cycleId, row.categoryId);
      const amount = sumMoney([allocations.get(key) ?? 0, row.amount]);
      allocations.set(key, amount);
      if (calendar && row.cycleId === selected.id) calendar.imported.set(row.categoryId, amount);
    }
    for (const row of db.select().from(budgetAllocations).all()) allocations.set(allocationKey(row.cycleId, row.categoryId), row.amount);

    let entryIndex = 0;
    let opening = new Map<string, number>();
    let onBudgetBalance = 0;
    const daily: { date: string; income: number; spending: number; utang: number; cashChange: number }[] = [];
    const reports = allCycles.slice(0, lastVisible + 1).map((cycle, index) => {
      const activity = new Map<string, number>();
      const flow = new Map<string, typeof daily[number]>();
      const selectedCycle = cycle.id === selected.id;
      const addFlow = (entry: Entry) => {
        const current = flow.get(entry.date) ?? { date: entry.date, income: 0, spending: 0, utang: 0, cashChange: 0 };
        if (!entry.parentTransactionId) current.cashChange = sumMoney([current.cashChange, entry.amount]);
        flow.set(entry.date, current);
        return current;
      };

      while (entryIndex < ledger.length && ledger[entryIndex].date <= cycle.endDate) {
        const entry = ledger[entryIndex++];
        if (!accountById.get(entry.accountId)?.onBudget) continue;
        if (!entry.parentTransactionId) onBudgetBalance = sumMoney([onBudgetBalance, entry.amount]);
        if (entry.date < cycle.startDate) continue;
        const point = addFlow(entry);
        const budgetActivity = classify(entry);
        if (!budgetActivity) continue;
        const { kind, categoryId } = budgetActivity;
        if (categoryId) activity.set(categoryId, sumMoney([activity.get(categoryId) ?? 0, entry.amount]));
        point[kind] = sumMoney([point[kind], kind === "spending" ? -entry.amount : entry.amount]);
      }

      const envelopes = envelopeBalances(expenseCategories.map((category) => {
        const rule = ruleFor(category.id, cycle.startDate);
        return { categoryId: category.id, budgeted: allocations.get(allocationKey(cycle.id, category.id)) ?? 0,
          activity: activity.get(category.id) ?? 0, rolloverMode: rule?.rolloverMode ?? "carry_over", sweepTargetId: rule?.sweepTargetId };
      }), opening);
      opening = closeCycle(envelopes).rollover;
      const rows = index >= firstVisible ? envelopes.map((entry, categoryIndex) => {
        const rule = ruleFor(entry.categoryId, cycle.startDate);
        return { ...entry, category: expenseCategories[categoryIndex], rule,
          editableRule: rulesByCategory.get(entry.categoryId),
          dueDate: rule?.isFixedBill && rule.dueDay ? fixedBillDueDate(cycle, rule.dueDay) : null,
          suggestedFunding: suggestedFunding({ type: rule?.fundingGoalType ?? "none", amount: rule?.fundingGoalAmount,
            targetDate: rule?.fundingTargetDate }, entry.available, entry.budgeted, cycle, allCycles) };
      }) : [];
      if (selectedCycle) daily.push(...flow.values());
      const points = [...flow.values()];
      return { cycle, rows, onBudgetBalance, available: availableToBudget(onBudgetBalance, envelopes),
        budgeted: sumMoney(envelopes.map(({ budgeted }) => budgeted)),
        spent: sumMoney(points.map(({ spending }) => spending)), income: sumMoney(points.map(({ income }) => income)),
        utang: sumMoney(points.map(({ utang }) => utang)) };
    });
    return { ...reports[selectedIndex], calendar, groups, daily, history: reports.slice(0, selectedIndex + 1),
      visibleCycles: reports.slice(firstVisible, lastVisible + 1), settings, currentMonth: active.nominalMonth, today: asOf };
  }).immediate();
}

export function setAllocation({ db }: BudgetDatabase, cycleId: number, categoryId: string, amount: number) {
  const category = db.select().from(categories).where(eq(categories.id, categoryId)).get();
  if (!category || category.isIncome) throw new RangeError("Choose an expense category.");
  db.insert(budgetAllocations).values({ cycleId, categoryId, amount: minorUnits(amount) })
    .onConflictDoUpdate({ target: [budgetAllocations.cycleId, budgetAllocations.categoryId], set: { amount } }).run();
}

export function applyBudgetShortcut(database: BudgetDatabase, cycleId: number, method: "copy_previous" | "fund_goals") {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const cycle = db.select().from(payCycles).where(eq(payCycles.id, cycleId)).get();
    if (!cycle) throw new RangeError("Choose a pay cycle.");
    const budget = budgetWorkspace(database, cycle.nominalMonth, undefined, { includeAdjacent: true });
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
