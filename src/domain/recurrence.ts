import { paydayForMonth, shiftDate, shiftMonth } from "./cycleEngine";

export function recurrenceDates(rule: { startDate: string; endDate: string | null; interval: "weekly" | "monthly" | "payday" },
  through: string, paydays: readonly string[] = []) {
  const last = rule.endDate && rule.endDate < through ? rule.endDate : through;
  if (last < rule.startDate) return [];
  if (rule.interval === "payday") return paydays.filter((date) => date >= rule.startDate && date <= last);
  const dates: string[] = [];
  if (rule.interval === "weekly") {
    for (let date = rule.startDate; date <= last; date = shiftDate(date, 7)) dates.push(date);
  } else {
    const paydayDay = Number(rule.startDate.slice(-2));
    for (let month = rule.startDate.slice(0, 7); month <= last.slice(0, 7); month = shiftMonth(month, 1)) {
      const date = paydayForMonth(month, { paydayDay, weekendRule: "exact" });
      if (date <= last) dates.push(date);
    }
  }
  return dates;
}
