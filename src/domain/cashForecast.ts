import { assertDate, type PayCycle } from "./cycleEngine";
import { minorUnits, sumMoney } from "./money";
import { userError } from "../i18n/errors";

export type ForecastEvent = { id: string; date: string; label: string; amount: number };

export function projectCashBalance({ balance, today, cycle, events, extraSpending = 0 }: {
  balance: number; today: string; cycle: PayCycle; events: readonly ForecastEvent[]; extraSpending?: number;
}) {
  assertDate(today);
  if (today < cycle.startDate || today > cycle.endDate) throw userError("errors.cycle.forecastOutsideCycle");
  if (minorUnits(extraSpending) < 0) throw userError("errors.money.positiveSpending");

  const days = new Map<string, ForecastEvent[]>();
  if (extraSpending) days.set(today, [{ id: "what-if", date: today, label: "What-if spending", amount: -extraSpending }]);
  for (const event of events) {
    const date = assertDate(event.date);
    if (date < today || date > cycle.endDate) continue;
    const items = days.get(date) ?? [];
    items.push(event);
    days.set(date, items);
  }

  let projectedBalance = minorUnits(balance);
  const afterSpending = sumMoney([balance, -extraSpending]);
  let lowestBalance = afterSpending;
  let shortfall = afterSpending < 0 ? { date: today, balance: afterSpending } : null;
  const timeline = [...days.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, entries]) => {
    const change = sumMoney(entries.map(({ amount }) => amount));
    projectedBalance = sumMoney([projectedBalance, change]);
    lowestBalance = Math.min(lowestBalance, projectedBalance);
    if (projectedBalance < 0 && (!shortfall || (shortfall.date === date && projectedBalance < shortfall.balance))) {
      shortfall = { date, balance: projectedBalance };
    }
    return { date, entries, change, balance: projectedBalance };
  });
  return { projectedBalance, safeToSpend: Math.max(0, lowestBalance), shortfall, timeline };
}
