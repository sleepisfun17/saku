"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { budgetDatabase, readSettings } from "@/db";
import { changeSidebarAccount, removeSidebarGroup, reorderSidebarGroup, saveSidebarGroup } from "@/db/accountSidebar";
import { deleteAccount, setAccountClosed, updateAccount } from "@/db/accounts";
import { repayAccountUtang, saveUtangAccount, unlinkUtangAccount } from "@/db/accountUtang";
import { applyBudgetShortcut, setAllocation } from "@/db/budget";
import { createCategory, createCategoryGroup, deleteCategory, deleteCategoryGroup, savePayeeRule, updateCategory, updateCategoryGroup } from "@/db/categories";
import { recordCashPlan, removeCashPlan, saveCashPlan } from "@/db/cashForecast";
import { createLedgerAccount, deleteLedgerEntry, saveLedgerEntry, toggleLedgerStatus } from "@/db/ledger";
import { reconcileAccount } from "@/db/reconciliation";
import { deleteRecurringCash, resolveRecurringCash, saveRecurringCash, toggleRecurringCash } from "@/db/recurrence";
import { accountTypes, contacts, recurrenceIntervals, transactionStatuses } from "@/db/schema";
import { dateFormats } from "@/domain/dateFormat";
import { saveCategoryRule, saveSettings } from "@/db/settings";
import { setSetupDismissed } from "@/db/setup";
import { createUtang, deleteUtang, deleteUtangPayment, logUtangPayment, updateUtang, updateUtangPayment } from "@/db/utang";
import { holidayCountries, holidayRules, weekendRules } from "@/domain/cycleEngine";
import { fundingGoalTypes, maxFundingRepeatMonths, rolloverModes } from "@/domain/envelopeEngine";
import { parseMoneyExpression } from "@/domain/money";
import type { MonthAmounts } from "@/domain/monthAmounts";
import { loadPublicHolidays, shouldLoadHolidays } from "@/domain/publicHolidays";
import { utangDirections } from "@/domain/utangEngine";
import { format, localizeError, userError } from "@/i18n/errors";
import { getMessages, type Messages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export type FormState = { error?: string; success?: boolean; message?: string };

export async function applyChange(_state: FormState, form: FormData): Promise<FormState> {
  const database = budgetDatabase();
  const { db, sqlite } = database;
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const required = (key: string, what: keyof Messages["errors"]["form"]["things"]) => {
    const value = field(key);
    if (!value) throw userError("errors.form.enter", { what: userError(`errors.form.things.${what}`) });
    return value;
  };
  const integer = (key: string, label: keyof Messages["errors"]["form"]["numbers"], { min, max }: { min?: number; max?: number } = {}) => {
    const text = field(key);
    const name = userError(`errors.form.numbers.${label}`);
    if (!text) throw userError("errors.form.enter", { what: name });
    const value = Number(text);
    if (!/^[+-]?\d+$/.test(text) || !Number.isSafeInteger(value)) throw userError("errors.form.integerWhole", { label: name });
    if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
      if (min !== undefined && max !== undefined) throw userError("errors.form.integerRange", { label: name, min, max });
      if (min !== undefined) throw userError("errors.form.integerMin", { label: name, min });
      throw userError("errors.form.integerMax", { label: name, max: max! });
    }
    return value;
  };
  const choice = <T extends string>(key: keyof Messages["errors"]["form"]["fields"], options: readonly T[]): T => {
    const value = options.find((option) => option === field(key));
    if (!value) throw userError("errors.form.chooseValid", { field: userError(`errors.form.fields.${key}`) });
    return value;
  };
  const amount = (value: string) => {
    const { currencySymbol, currencyDecimals } = readSettings(database);
    return parseMoneyExpression(value, currencyDecimals, currencySymbol);
  };
  const contact = () => {
    const contactId = field("contactId");
    if (contactId && contactId !== "new") return contactId;
    const name = required("contactName", "contactName");
    const existing = db.select().from(contacts).all().find((row) => row.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    const id = randomUUID();
    db.insert(contacts).values({ id, name }).run();
    return id;
  };

  const categoryRule = (categoryId: string) => {
    const rolloverMode = choice("rolloverMode", rolloverModes);
    const fundingGoalType = choice("fundingGoalType", fundingGoalTypes);
    const isFixedBill = field("isFixedBill") === "on";
    return { categoryId, rolloverMode,
      sweepTargetId: rolloverMode === "sweep_to_category" ? required("sweepTargetId", "sweepTarget") : null,
      fundingGoalType, fundingGoalAmount: fundingGoalType === "none" ? null : amount(field("fundingGoalAmount")),
      fundingTargetDate: fundingGoalType === "target_by_date" ? required("fundingTargetDate", "targetDate") : null,
      fundingRepeatMonths: fundingGoalType === "target_by_date" && field("fundingRepeatMonths") && field("fundingRepeatMonths") !== "0"
        ? integer("fundingRepeatMonths", "repeatMonths", { min: 1, max: maxFundingRepeatMonths }) : null,
      isFixedBill, dueDay: isFixedBill && field("dueDay") ? integer("dueDay", "dueDay", { min: 1, max: 31 }) : null };
  };

  const locale = await getServerLocale();
  let message: string | undefined;
  try {
    switch (field("operation")) {
      case "allocate":
        setAllocation(database, integer("cycleId", "cycleId"), field("categoryId"), amount(field("amount")));
        break;
      case "budget-shortcut":
        applyBudgetShortcut(database, integer("cycleId", "cycleId"), choice("method", ["copy_previous", "fund_goals"]));
        break;
      case "ledger": {
        const categoryId = field("categoryId");
        const splitAmounts = form.getAll("splitAmount").map(String);
        const splitCategories = form.getAll("splitCategory").map(String);
        const splitNotes = form.getAll("splitNotes").map(String);
        saveLedgerEntry(database, {
          id: field("id") || undefined, accountId: field("accountId"), date: field("date"), amount: amount(field("amount")),
          payeeName: field("payeeName"), categoryId: !form.has("categoryId") || categoryId === "auto" ? undefined : categoryId || null,
          notes: field("notes"), status: choice("status", transactionStatuses), transferAccountId: field("transferAccountId") || undefined,
          requireAmount: true, useBackupAccount: true,
          splits: splitAmounts.map((value, index) => ({ amount: amount(value), categoryId: splitCategories[index] || null, notes: splitNotes[index] ?? "" })),
        });
        break;
      }
      case "ledger-toggle-status":
        toggleLedgerStatus(database, required("id", "transaction"));
        break;
      case "ledger-delete":
        deleteLedgerEntry(database, required("id", "transaction"));
        break;
      case "cash-plan": {
        const signedAmount = amount(field("amount"));
        if (signedAmount <= 0) throw userError("errors.money.positive");
        const kind = choice("kind", ["payment", "income"] as const);
        saveCashPlan(database, { id: field("id") || undefined, accountId: field("accountId"), title: field("title"),
          dueDate: field("dueDate"), dueDateEnd: field("dueDateEnd") || null,
          amount: kind === "payment" ? -signedAmount : signedAmount, categoryId: field("categoryId") || null });
        break;
      }
      case "cash-plan-remove":
        removeCashPlan(database, field("id"));
        break;
      case "cash-plan-record": {
        const existingTransactionId = field("existingTransactionId") || undefined;
        if (existingTransactionId) {
          recordCashPlan(database, field("id"), "", undefined, existingTransactionId);
        } else {
          const actual = field("amount") ? amount(field("amount")) : undefined;
          recordCashPlan(database, field("id"), field("date"), actual);
        }
        break;
      }
      case "recurring-cash": {
        const value = amount(field("amount"));
        if (value <= 0) throw userError("errors.money.positive");
        const windowDays = field("windowDays") ? integer("windowDays", "windowDays", { min: 0 }) : 0;
        const sign = choice("kind", ["payment", "income"]) === "payment" ? -1 : 1;
        const monthAmounts: MonthAmounts = {};
        for (let month = 1; field("byMonth") === "on" && month <= 12; month++) {
          if (!field(`monthAmount${month}`)) continue;
          const monthAmount = amount(field(`monthAmount${month}`));
          if (monthAmount <= 0) throw userError("errors.money.positive");
          monthAmounts[month] = sign * monthAmount;
        }
        const businessDayRule = form.has("businessDayRule") ? choice("businessDayRule", holidayRules) : "exact";
        saveRecurringCash(database, { id: field("id") || undefined, accountId: field("accountId"), title: field("title"),
          startDate: field("startDate"), endDate: field("endDate") || null, interval: choice("interval", recurrenceIntervals),
          windowDays, businessDayRule, monthAmounts, amount: sign * value, categoryId: field("categoryId") || null });
        break;
      }
      case "recurring-toggle":
        toggleRecurringCash(database, field("id"), choice("active", ["true", "false"]) === "true");
        break;
      case "recurring-delete":
        deleteRecurringCash(database, field("id"));
        break;
      case "recurring-resolve": {
        const existingTransactionId = field("existingTransactionId") || undefined;
        if (existingTransactionId) {
          resolveRecurringCash(database, field("id"), field("dueDate"), undefined, undefined, existingTransactionId);
        } else {
          const actual = field("amount") ? amount(field("amount")) : undefined;
          resolveRecurringCash(database, field("id"), field("dueDate"), field("skip") === "true" ? undefined : required("date", "transactionDate"), actual);
        }
        break;
      }
      case "reconcile-account":
        reconcileAccount(database, { accountId: field("accountId"), date: field("date"), balance: amount(field("balance")),
          clearedIds: form.getAll("clearedId").map(String), uncheckedIds: form.getAll("uncheckedId").map(String) });
        break;
      case "loan":
        sqlite.transaction(() => {
          createUtang(database, { contactId: contact(), title: required("title", "loanTitle"), direction: choice("direction", utangDirections),
            principal: amount(field("amount")), date: field("date"), dueDate: field("dueDate"), notes: field("notes"), accountId: field("accountId") });
        }).immediate();
        break;
      case "repay":
        logUtangPayment(database, { recordId: field("id"), date: field("date"), amount: amount(field("amount")), notes: field("notes"), accountId: field("accountId") });
        break;
      case "loan-update":
        sqlite.transaction(() => {
          updateUtang(database, { id: field("id"), contactId: contact(), title: required("title", "loanTitle"),
            direction: form.has("direction") ? choice("direction", utangDirections) : undefined,
            principal: amount(field("amount")), date: field("date"), dueDate: field("dueDate"), notes: field("notes"), accountId: field("accountId") });
        }).immediate();
        break;
      case "loan-delete":
        deleteUtang(database, field("id"));
        break;
      case "repay-update":
        updateUtangPayment(database, { id: field("id"), date: field("date"), amount: amount(field("amount")), notes: field("notes"), accountId: field("accountId") });
        break;
      case "repay-delete":
        deleteUtangPayment(database, field("id"));
        break;
      case "link-utang-account":
        sqlite.transaction(() => {
          saveUtangAccount(database, { accountId: field("accountId"), contactId: contact(), direction: choice("direction", utangDirections), dueDate: field("dueDate") });
        }).immediate();
        break;
      case "unlink-utang-account":
        unlinkUtangAccount(database, field("accountId"));
        break;
      case "repay-utang-account":
        repayAccountUtang(database, { accountId: field("id"), walletId: field("accountId"), date: field("date"), amount: amount(field("amount")), notes: field("notes") });
        break;
      case "settings": {
        const existing = readSettings(database);
        const holidayCountry = form.has("holidayCountry") ? choice("holidayCountry", holidayCountries) : existing.holidayCountry;
        let publicHolidays = existing.publicHolidays;
        if (shouldLoadHolidays(holidayCountry, existing, field("refreshHolidays") === "on")) {
          const calendar = await loadPublicHolidays(holidayCountry, {
            cachedJapanDates: existing.holidayCountry === "JP" ? publicHolidays : [],
          });
          publicHolidays = calendar.dates;
          if (calendar.usedOfflineJapanCalendar) {
            const lastYear = publicHolidays.at(-1)!.slice(0, 4);
            message = format(getMessages(locale).errors.settings.offlineJapan, { year: lastYear });
          }
        }
        saveSettings(database, { paydayDay: integer("paydayDay", "paydayDay", { min: 1, max: 31 }), weekendRule: choice("weekendRule", weekendRules),
          currencySymbol: field("currencySymbol"), currencyDecimals: integer("currencyDecimals", "currencyDecimals", { min: 0, max: 2 }), timeZone: field("timeZone"),
          holidayCountry, publicHolidays,
          dateFormat: form.has("dateFormat") ? choice("dateFormat", dateFormats) : undefined,
          holidayRule: form.has("holidayRule") ? choice("holidayRule", holidayRules) : undefined,
          holidays: form.has("holidays") ? field("holidays").split(/[\s,]+/).filter(Boolean) : undefined },
          undefined, field("cycleScope") === "all" ? "all" : "transition");
        break;
      }
      case "account": {
        const opening = field("openingAmount");
        createLedgerAccount(database, { name: required("name", "accountName"),
          type: choice("type", accountTypes), onBudget: field("scope") === "on" },
          opening ? { date: field("openingDate"), amount: amount(opening) } : undefined);
        break;
      }
      case "account-update":
        updateAccount(database, { id: field("id"), name: required("name", "accountName"), type: choice("type", accountTypes),
          onBudget: form.has("scope") ? field("scope") === "on" : undefined,
          backupAccountId: form.has("backupAccountId") ? field("backupAccountId") || null : undefined });
        break;
      case "account-close":
        setAccountClosed(database, field("id"), true);
        break;
      case "account-reopen":
        setAccountClosed(database, field("id"), false);
        break;
      case "account-delete":
        deleteAccount(database, field("id"));
        break;
      case "sidebar-group-create":
        saveSidebarGroup(database, field("name"));
        break;
      case "sidebar-group-rename":
        saveSidebarGroup(database, field("name"), required("id", "accountGroup"));
        break;
      case "sidebar-group-move":
        reorderSidebarGroup(database, field("id"), choice("direction", ["up", "down"] as const));
        break;
      case "sidebar-group-drop":
        reorderSidebarGroup(database, field("id"), { targetId: required("targetId", "dropTarget"), after: field("after") === "true" });
        break;
      case "sidebar-group-remove":
        removeSidebarGroup(database, field("id"));
        break;
      case "sidebar-account-move":
        changeSidebarAccount(database, field("id"), { direction: choice("direction", ["up", "down"]) });
        break;
      case "sidebar-account-group":
        changeSidebarAccount(database, field("id"), { groupId: field("groupId") || null });
        break;
      case "sidebar-account-drop":
        changeSidebarAccount(database, field("id"), { groupId: field("groupId") || null,
          placement: { targetId: field("targetId") || null, after: field("after") === "true" } });
        break;
      case "group":
        createCategoryGroup(database, { name: required("name", "groupName"), isIncome: field("isIncome") === "on" });
        break;
      case "group-update":
        updateCategoryGroup(database, { id: field("id"), name: required("name", "groupName"), hidden: field("hidden") === "on" });
        break;
      case "group-delete":
        deleteCategoryGroup(database, field("id"));
        break;
      case "category":
        createCategory(database, { name: required("name", "categoryName"), groupId: field("groupId") });
        break;
      case "category-update":
        // One transaction, so a mistake in the rules also leaves the name and group unsaved.
        sqlite.transaction(() => {
          updateCategory(database, { id: field("id"), name: required("name", "categoryName"), groupId: field("groupId"), hidden: field("hidden") === "on" });
          if (form.has("rolloverMode")) saveCategoryRule(database, categoryRule(field("id")));
        }).immediate();
        break;
      case "category-delete":
        deleteCategory(database, field("id"));
        break;
      case "setup-dismiss":
        setSetupDismissed(database, true);
        break;
      case "setup-show":
        setSetupDismissed(database, false);
        break;
      case "payee-rule":
        savePayeeRule(database, field("payeeId"), field("categoryId") || null);
        break;
      default: throw userError("errors.form.unsupportedAction");
    }
  } catch (error) {
    if (error instanceof RangeError) return { error: localizeError(error, locale) };
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code.startsWith("SQLITE_CONSTRAINT")) return { error: getMessages(locale).errors.generic.constraint };
    console.error(error);
    return { error: getMessages(locale).errors.generic.notSaved };
  }
  revalidatePath("/", "layout");
  return message ? { success: true, message } : { success: true };
}
