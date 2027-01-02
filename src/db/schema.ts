import { sql, type SQLWrapper } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { holidayCountries, holidayRules, weekendRules } from "../domain/cycleEngine";
import { dateFormats } from "../domain/dateFormat";
import { fundingGoalTypes, rolloverModes } from "../domain/envelopeEngine";
import { utangDirections, utangStatuses } from "../domain/utangEngine";

const exactMoney = (column: SQLWrapper) => sql`typeof(${column}) = 'integer' and ${column} between -9007199254740991 and 9007199254740991`;

export const cycleSettings = sqliteTable("cycle_settings", {
  id: integer("id").primaryKey().default(1),
  paydayDay: integer("payday_day").notNull().default(25),
  weekendRule: text("weekend_rule", { enum: weekendRules }).notNull().default("exact"),
  currencySymbol: text("currency_symbol").notNull().default("¥"),
  currencyDecimals: integer("currency_decimals").notNull().default(0),
  timeZone: text("time_zone").notNull().default("Asia/Tokyo"),
  holidayRule: text("holiday_rule", { enum: holidayRules }).notNull().default("exact"),
  holidays: text("holidays", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  holidayCountry: text("holiday_country", { enum: holidayCountries }).notNull().default("manual"),
  publicHolidays: text("public_holidays", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  dateFormat: text("date_format", { enum: dateFormats }).notNull().default("yyyy/MM/dd"),
  settingsReviewed: integer("settings_reviewed", { mode: "boolean" }).notNull().default(false),
  setupDismissed: integer("setup_dismissed", { mode: "boolean" }).notNull().default(false),
}, (t) => [
  check("single_settings_row", sql`${t.id} = 1`),
  check("valid_payday", sql`typeof(${t.paydayDay}) = 'integer' and ${t.paydayDay} between 1 and 31`),
  check("valid_weekend_rule", sql`${t.weekendRule} in ('exact', 'previous_friday', 'next_monday')`),
  check("valid_currency_decimals", sql`${t.currencyDecimals} in (0, 1, 2)`),
  check("valid_date_format", sql`${t.dateFormat} in ('yyyy/MM/dd', 'yyyy-MM-dd', 'yyyyMMdd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'locale')`),
]);

export const payCycles = sqliteTable("pay_cycles", {
  id: integer("id").primaryKey(),
  nominalMonth: text("nominal_month").notNull().unique(),
  startDate: text("start_date").notNull().unique(),
  endDate: text("end_date").notNull(),
}, (t) => [check("valid_cycle_range", sql`${t.startDate} <= ${t.endDate}`)]);

export const categoryGroups = sqliteTable("category_groups", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
  isIncome: integer("is_income", { mode: "boolean" }).notNull().default(false),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  externalId: text("external_id").unique(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey().notNull(),
  groupId: text("group_id").notNull().references(() => categoryGroups.id),
  name: text("name").notNull(),
  isIncome: integer("is_income", { mode: "boolean" }).notNull().default(false),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  externalId: text("external_id").unique(),
  actualRolloverThroughCycleId: integer("actual_rollover_through_cycle_id").references(() => payCycles.id),
}, (t) => [index("categories_by_group").on(t.groupId)]);

export const categoryRules = sqliteTable("category_rules", {
  categoryId: text("category_id").primaryKey().notNull().references(() => categories.id),
  rolloverMode: text("rollover_mode", { enum: rolloverModes }).notNull().default("carry_over"),
  sweepTargetId: text("sweep_target_id").references(() => categories.id),
  fundingGoalType: text("funding_goal_type", { enum: fundingGoalTypes }).notNull().default("none"),
  fundingGoalAmount: integer("funding_goal_amount"),
  fundingTargetDate: text("funding_target_date"),
  fundingRepeatMonths: integer("funding_repeat_months"),
  isFixedBill: integer("is_fixed_bill", { mode: "boolean" }).notNull().default(false),
  dueDay: integer("due_day"),
}, (t) => [
  check("valid_rollover_rule", sql`(${t.rolloverMode} in ('carry_over', 'reset_zero') and ${t.sweepTargetId} is null) or (${t.rolloverMode} = 'sweep_to_category' and ${t.sweepTargetId} is not null and ${t.sweepTargetId} <> ${t.categoryId})`),
  check("valid_goal", sql`(${t.fundingGoalType} = 'none' and ${t.fundingGoalAmount} is null and ${t.fundingTargetDate} is null) or
    (${t.fundingGoalType} in ('fixed_per_cycle', 'cap_max', 'target_by_date') and ${exactMoney(t.fundingGoalAmount)} and ${t.fundingGoalAmount} >= 0 and
      (${t.fundingGoalType} = 'target_by_date') = (${t.fundingTargetDate} is not null))`),
  check("valid_goal_repeat", sql`${t.fundingRepeatMonths} is null or (${t.fundingGoalType} = 'target_by_date' and typeof(${t.fundingRepeatMonths}) = 'integer' and ${t.fundingRepeatMonths} between 1 and 24)`),
  check("valid_due_day", sql`${t.isFixedBill} in (0, 1) and (${t.dueDay} is null or (${t.isFixedBill} = 1 and typeof(${t.dueDay}) = 'integer' and ${t.dueDay} between 1 and 31))`),
]);

export const categoryRuleHistory = sqliteTable("category_rule_history", {
  categoryId: text("category_id").notNull().references(() => categories.id),
  endingBefore: text("ending_before").notNull(),
  rolloverMode: text("rollover_mode", { enum: rolloverModes }).notNull(),
  sweepTargetId: text("sweep_target_id").references(() => categories.id),
  fundingGoalType: text("funding_goal_type", { enum: fundingGoalTypes }).notNull(),
  fundingGoalAmount: integer("funding_goal_amount"),
  fundingTargetDate: text("funding_target_date"),
  fundingRepeatMonths: integer("funding_repeat_months"),
  isFixedBill: integer("is_fixed_bill", { mode: "boolean" }).notNull(),
  dueDay: integer("due_day"),
}, (t) => [
  primaryKey({ columns: [t.categoryId, t.endingBefore] }),
  check("valid_historical_goal_amount", sql`${t.fundingGoalAmount} is null or (${exactMoney(t.fundingGoalAmount)} and ${t.fundingGoalAmount} >= 0)`),
]);

export const budgetAllocations = sqliteTable("budget_allocations", {
  cycleId: integer("cycle_id").notNull().references(() => payCycles.id),
  categoryId: text("category_id").notNull().references(() => categories.id),
  amount: integer("amount").notNull(),
}, (t) => [
  primaryKey({ columns: [t.cycleId, t.categoryId] }),
  check("valid_allocation_amount", exactMoney(t.amount)),
]);

export const actualAllocations = sqliteTable("actual_allocations", {
  externalId: text("external_id").primaryKey().notNull(),
  cycleId: integer("cycle_id").notNull().references(() => payCycles.id),
  categoryId: text("category_id").notNull().references(() => categories.id),
  amount: integer("amount").notNull(),
  sourceCarryover: integer("source_carryover", { mode: "boolean" }),
}, (t) => [
  index("actual_allocations_by_cycle").on(t.cycleId, t.categoryId),
  check("valid_actual_amount", exactMoney(t.amount)),
  check("valid_actual_carryover", sql`${t.sourceCarryover} in (0, 1)`),
]);

export const actualAllocationReferences = sqliteTable("actual_allocation_references", {
  externalId: text("external_id").primaryKey().notNull(),
  cycleId: integer("cycle_id").notNull().references(() => payCycles.id),
  categoryId: text("category_id").references(() => categories.id),
  sourceCategoryId: text("source_category_id"),
  sourceCategoryName: text("source_category_name"),
  sourceAmount: integer("source_amount").notNull(),
  sourceCarryover: integer("source_carryover", { mode: "boolean" }).notNull(),
  reason: text("reason", { enum: ["income", "missing_category"] }).notNull(),
}, (t) => [
  index("actual_allocation_references_by_cycle").on(t.cycleId),
  check("valid_actual_reference_amount", exactMoney(t.sourceAmount)),
  check("valid_actual_reference_reason", sql`(${t.reason} = 'income' and ${t.categoryId} is not null) or (${t.reason} = 'missing_category' and ${t.categoryId} is null)`),
]);

export const accountTypes = ["cash", "checking", "e_wallet", "credit_card", "savings", "investment", "other"] as const;
export const sidebarAccountGroups = sqliteTable("sidebar_account_groups", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
  type: text("type", { enum: accountTypes }).notNull(),
  onBudget: integer("on_budget", { mode: "boolean" }).notNull().default(true),
  closed: integer("closed", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  sidebarGroupId: text("sidebar_group_id").references(() => sidebarAccountGroups.id, { onDelete: "set null" }),
  sidebarOrder: integer("sidebar_order"),
  externalId: text("external_id").unique(),
  /** Pays what this account is short of. Its own balance is used first. */
  backupAccountId: text("backup_account_id").references((): AnySQLiteColumn => accounts.id, { onDelete: "set null" }),
}, (t) => [
  check("valid_account_type", sql`${t.type} in ('cash', 'checking', 'e_wallet', 'credit_card', 'savings', 'investment', 'other')`),
  check("valid_account_flags", sql`${t.onBudget} in (0, 1) and ${t.closed} in (0, 1)`),
]);

export const payees = sqliteTable("payees", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
  transferAccountId: text("transfer_account_id").references(() => accounts.id),
  externalId: text("external_id").unique(),
});

export const payeeRules = sqliteTable("payee_rules", {
  payeeId: text("payee_id").primaryKey().notNull().references(() => payees.id),
  categoryId: text("category_id").notNull().references(() => categories.id),
});

export const transactionKinds = ["regular", "transfer", "utang", "opening_balance"] as const;
export const transactionStatuses = ["uncleared", "cleared", "reconciled"] as const;
export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey().notNull(),
  accountId: text("account_id").notNull().references(() => accounts.id),
  date: text("date").notNull(),
  amount: integer("amount").notNull(),
  payeeId: text("payee_id").references(() => payees.id),
  categoryId: text("category_id").references(() => categories.id),
  notes: text("notes").notNull().default(""),
  status: text("status", { enum: transactionStatuses }).notNull().default("uncleared"),
  kind: text("kind", { enum: transactionKinds }).notNull().default("regular"),
  isSplitParent: integer("is_split_parent", { mode: "boolean" }).notNull().default(false),
  parentTransactionId: text("parent_transaction_id").references((): AnySQLiteColumn => transactions.id, { onDelete: "cascade" }),
  transferTransactionId: text("transfer_transaction_id").references((): AnySQLiteColumn => transactions.id, { onDelete: "set null" }),
  externalId: text("external_id").unique(),
  /** On a transfer that Saku added from a backup account: the payment it was for. */
  coversTransactionId: text("covers_transaction_id").references((): AnySQLiteColumn => transactions.id, { onDelete: "set null" }),
}, (t) => [
  uniqueIndex("transaction_cover").on(t.coversTransactionId),
  index("transactions_by_date").on(t.date),
  index("transactions_by_account_date").on(t.accountId, t.date),
  index("transactions_by_parent").on(t.parentTransactionId),
  uniqueIndex("transaction_counterpart").on(t.transferTransactionId),
  check("valid_transaction_amount", exactMoney(t.amount)),
  check("valid_transaction_status", sql`${t.status} in ('uncleared', 'cleared', 'reconciled')`),
  check("valid_transaction_kind", sql`${t.kind} in ('regular', 'transfer', 'utang', 'opening_balance')`),
  check("valid_transaction_links", sql`(${t.parentTransactionId} is null or (${t.parentTransactionId} <> ${t.id} and ${t.isSplitParent} = 0)) and (${t.transferTransactionId} is null or (${t.transferTransactionId} <> ${t.id} and ${t.kind} = 'transfer'))`),
]);

export const plannedCashEntries = sqliteTable("planned_cash_entries", {
  id: text("id").primaryKey().notNull(),
  accountId: text("account_id").notNull().references(() => accounts.id),
  title: text("title").notNull(),
  dueDate: text("due_date").notNull(),
  dueDateEnd: text("due_date_end"),
  amount: integer("amount").notNull(),
  categoryId: text("category_id").references(() => categories.id),
  transactionId: text("transaction_id").unique().references(() => transactions.id),
}, (t) => [
  index("planned_cash_entries_by_account").on(t.accountId, t.dueDate),
  check("valid_planned_cash_amount", sql`${exactMoney(t.amount)} and ${t.amount} <> 0`),
  check("valid_planned_due_window", sql`${t.dueDateEnd} is null or ${t.dueDateEnd} >= ${t.dueDate}`),
]);

export const accountReconciliations = sqliteTable("account_reconciliations", {
  accountId: text("account_id").notNull().references(() => accounts.id),
  statementDate: text("statement_date").notNull(),
  statementBalance: integer("statement_balance").notNull(),
}, (t) => [
  primaryKey({ columns: [t.accountId, t.statementDate] }),
  check("valid_statement_balance", exactMoney(t.statementBalance)),
]);

/** `bimonthly` is every two months, as Japanese water bills are. */
export const recurrenceIntervals = ["weekly", "monthly", "bimonthly", "yearly", "payday"] as const;
export const recurringCashEntries = sqliteTable("recurring_cash_entries", {
  id: text("id").primaryKey().notNull(),
  accountId: text("account_id").notNull().references(() => accounts.id),
  title: text("title").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date"),
  amount: integer("amount").notNull(),
  categoryId: text("category_id").references(() => categories.id),
  interval: text("interval", { enum: recurrenceIntervals }).notNull(),
  windowDays: integer("window_days").notNull().default(0),
  businessDayRule: text("business_day_rule", { enum: holidayRules }).notNull().default("exact"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
}, (t) => [index("recurring_cash_by_account").on(t.accountId),
  check("valid_recurring_cash_amount", sql`${exactMoney(t.amount)} and ${t.amount} <> 0`),
  check("valid_recurrence", sql`${t.interval} in ('weekly', 'monthly', 'bimonthly', 'yearly', 'payday') and ${t.active} in (0, 1) and (${t.endDate} is null or ${t.endDate} >= ${t.startDate}) and typeof(${t.windowDays}) = 'integer' and ${t.windowDays} between 0 and 28 and ${t.businessDayRule} in ('exact', 'previous_business_day', 'next_business_day')`),
]);

/** Amounts for a schedule whose bill changes through the year. A month without a row uses the schedule's own amount. */
export const recurringCashMonthAmounts = sqliteTable("recurring_cash_month_amounts", {
  scheduleId: text("schedule_id").notNull().references(() => recurringCashEntries.id),
  month: integer("month").notNull(),
  amount: integer("amount").notNull(),
}, (t) => [primaryKey({ columns: [t.scheduleId, t.month] }),
  check("valid_month_amount", sql`typeof(${t.month}) = 'integer' and ${t.month} between 1 and 12 and ${exactMoney(t.amount)} and ${t.amount} <> 0`),
]);

export const recurringCashResolutions = sqliteTable("recurring_cash_resolutions", {
  scheduleId: text("schedule_id").notNull().references(() => recurringCashEntries.id),
  dueDate: text("due_date").notNull(),
  transactionId: text("transaction_id").unique().references(() => transactions.id),
}, (t) => [primaryKey({ columns: [t.scheduleId, t.dueDate] })]);

export const statementMatches = sqliteTable("statement_matches", {
  accountId: text("account_id").notNull().references(() => accounts.id),
  sourceKey: text("source_key").notNull(),
  transactionId: text("transaction_id").notNull().unique().references(() => transactions.id),
}, (t) => [primaryKey({ columns: [t.accountId, t.sourceKey] })]);

export const contacts = sqliteTable("contacts", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
});

export const utangAccountLinks = sqliteTable("utang_account_links", {
  accountId: text("account_id").primaryKey().notNull().references(() => accounts.id),
  contactId: text("contact_id").notNull().references(() => contacts.id),
  direction: text("direction", { enum: utangDirections }).notNull(),
  dueDate: text("due_date"),
}, (t) => [check("valid_utang_account_direction", sql`${t.direction} in ('lent', 'borrowed')`)]);

export const utangRecords = sqliteTable("utang_records", {
  id: text("id").primaryKey().notNull(),
  contactId: text("contact_id").notNull().references(() => contacts.id),
  direction: text("direction", { enum: utangDirections }).notNull(),
  title: text("title").notNull(),
  principalAmount: integer("principal_amount").notNull(),
  remainingAmount: integer("remaining_amount").notNull(),
  createdDate: text("created_date").notNull(),
  dueDate: text("due_date"),
  status: text("status", { enum: utangStatuses }).notNull(),
  notes: text("notes").notNull().default(""),
  transactionId: text("transaction_id").unique().references(() => transactions.id),
}, (t) => [
  index("utang_by_contact").on(t.contactId),
  check("valid_utang_amounts", sql`${exactMoney(t.principalAmount)} and ${exactMoney(t.remainingAmount)} and ${t.principalAmount} > 0 and ${t.remainingAmount} between 0 and ${t.principalAmount}`),
  check("valid_utang_status", sql`${t.status} = case when ${t.remainingAmount} = 0 then 'settled' when ${t.remainingAmount} = ${t.principalAmount} then 'open' else 'partial' end`),
  check("valid_utang_direction", sql`${t.direction} in ('lent', 'borrowed')`),
  check("valid_utang_due_date", sql`${t.dueDate} is null or ${t.dueDate} >= ${t.createdDate}`),
]);

export const utangPayments = sqliteTable("utang_payments", {
  id: text("id").primaryKey().notNull(),
  recordId: text("record_id").notNull().references(() => utangRecords.id),
  date: text("date").notNull(),
  amount: integer("amount").notNull(),
  notes: text("notes").notNull().default(""),
  transactionId: text("transaction_id").unique().references(() => transactions.id),
}, (t) => [
  index("payments_by_record_date").on(t.recordId, t.date),
  check("valid_payment_amount", sql`${exactMoney(t.amount)} and ${t.amount} > 0`),
]);
