import { holidayRules, paydayForMonth, shiftDate, shiftMonth } from "./cycleEngine";

export function recurrenceDates(
  rule: {
    startDate: string;
    endDate: string | null;
    interval: "weekly" | "monthly" | "bimonthly" | "yearly" | "payday";
    businessDayRule?: (typeof holidayRules)[number];
  },
  through: string,
  paydays: readonly string[] = [],
  calendar?: { holidays?: readonly string[]; publicHolidays?: readonly string[] },
) {
  const last = rule.endDate && rule.endDate < through ? rule.endDate : through;
  if (rule.interval === "payday") return paydays.filter((date) => date >= rule.startDate && date <= last);
  const dates: string[] = [];
  if (rule.interval === "weekly") {
    for (let date = rule.startDate; date <= last; date = shiftDate(date, 7)) dates.push(date);
  } else {
    const paydayDay = Number(rule.startDate.slice(-2));
    const businessRule = rule.businessDayRule ?? "exact";
    const weekendRule =
      businessRule === "next_business_day"
        ? "next_monday"
        : businessRule === "previous_business_day"
          ? "previous_friday"
          : "exact";
    // Yearly repeats keep the start date's month and day (Feb 29 falls back to Feb 28 in other years).
    const step = rule.interval === "yearly" ? 12 : rule.interval === "bimonthly" ? 2 : 1;
    // A business day rule can pull next month's date back into this one, so look one month past the horizon.
    const horizon = shiftMonth(through.slice(0, 7), 1);
    const lastMonth = rule.endDate && rule.endDate.slice(0, 7) < horizon ? rule.endDate.slice(0, 7) : horizon;
    for (let month = rule.startDate.slice(0, 7); month <= lastMonth; month = shiftMonth(month, step)) {
      const date = paydayForMonth(month, {
        paydayDay,
        weekendRule,
        holidayRule: businessRule,
        holidays: calendar?.holidays ?? [],
        publicHolidays: calendar?.publicHolidays ?? [],
      });
      if (date <= last) dates.push(date);
    }
  }
  return dates;
}
