"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { budgetDatabase, readSettings } from "@/db";
import { changeSidebarAccount, removeSidebarGroup, reorderSidebarGroup, saveSidebarGroup } from "@/db/accountSidebar";
import { repayAccountUtang, saveUtangAccount, unlinkUtangAccount } from "@/db/accountUtang";
import { applyBudgetShortcut, setAllocation } from "@/db/budget";
import { recordCashPlan, removeCashPlan, saveCashPlan } from "@/db/cashForecast";
import { createLedgerAccount, deleteLedgerEntry, saveLedgerEntry, toggleLedgerStatus } from "@/db/ledger";
import { reconcileAccount } from "@/db/reconciliation";
import { resolveRecurringCash, saveRecurringCash, toggleRecurringCash } from "@/db/recurrence";
import { accountTypes, categories, categoryGroups, contacts, payeeRules, payees, recurrenceIntervals, transactionStatuses } from "@/db/schema";
import { saveCategoryRule, saveSettings } from "@/db/settings";
import { createUtang, logUtangPayment } from "@/db/utang";
import { holidayCountries, holidayRules, weekendRules } from "@/domain/cycleEngine";
import { fundingGoalTypes, rolloverModes } from "@/domain/envelopeEngine";
import { parseMoney, parseMoneyExpression } from "@/domain/money";
import { loadPublicHolidays } from "@/domain/publicHolidays";
import { utangDirections } from "@/domain/utangEngine";

export type FormState = { error?: string; success?: boolean; message?: string };

export async function applyChange(_state: FormState, form: FormData): Promise<FormState> {
  const database = budgetDatabase();
  const { db, sqlite } = database;
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const required = (key: string, label: string) => {
    const value = field(key);
    if (!value) throw new RangeError(`Enter ${label}.`);
    return value;
  };
  const choice = <T extends string>(key: string, options: readonly T[]): T => {
    const value = options.find((option) => option === field(key));
    if (!value) throw new RangeError(`Choose a valid ${key}.`);
    return value;
  };
  const amount = (value: string) => parseMoney(value, readSettings(database).currencyDecimals);
  const expressionAmount = (value: string) => parseMoneyExpression(value, readSettings(database).currencyDecimals);
  const contact = () => {
    const contactId = field("contactId");
    if (contactId && contactId !== "new") return contactId;
    const name = required("contactName", "a contact name");
    const existing = db.select().from(contacts).all().find((row) => row.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    const id = randomUUID();
    db.insert(contacts).values({ id, name }).run();
    return id;
  };

  let message: string | undefined;
  try {
    switch (field("operation")) {
      case "allocate":
        setAllocation(database, Number(field("cycleId")), field("categoryId"), amount(field("amount")));
        break;
      case "budget-shortcut":
        applyBudgetShortcut(database, Number(field("cycleId")), choice("method", ["copy_previous", "fund_goals"]));
        break;
      case "ledger": {
        const categoryId = field("categoryId");
        const splitAmounts = form.getAll("splitAmount").map(String);
        const splitCategories = form.getAll("splitCategory").map(String);
        const splitNotes = form.getAll("splitNotes").map(String);
        saveLedgerEntry(database, {
          id: field("id") || undefined, accountId: field("accountId"), date: field("date"), amount: expressionAmount(field("amount")),
          payeeName: field("payeeName"), categoryId: !form.has("categoryId") || categoryId === "auto" ? undefined : categoryId || null,
          notes: field("notes"), status: choice("status", transactionStatuses), transferAccountId: field("transferAccountId") || undefined,
          splits: splitAmounts.map((value, index) => ({ amount: expressionAmount(value), categoryId: splitCategories[index] || null, notes: splitNotes[index] ?? "" })),
        });
        break;
      }
      case "ledger-toggle-status":
        toggleLedgerStatus(database, required("id", "a transaction"));
        break;
      case "ledger-delete":
        deleteLedgerEntry(database, required("id", "a transaction"));
        break;
      case "cash-plan": {
        const signedAmount = expressionAmount(field("amount"));
        if (signedAmount <= 0) throw new RangeError("Enter an amount greater than zero.");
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
          const actual = field("amount") ? expressionAmount(field("amount")) : undefined;
          recordCashPlan(database, field("id"), field("date"), actual);
        }
        break;
      }
      case "recurring-cash": {
        const value = expressionAmount(field("amount"));
        if (value <= 0) throw new RangeError("Enter an amount greater than zero.");
        const windowDays = field("windowDays") ? Number(field("windowDays")) : 0;
        const businessDayRule = form.has("businessDayRule") ? choice("businessDayRule", holidayRules) : "exact";
        saveRecurringCash(database, { id: field("id") || undefined, accountId: field("accountId"), title: field("title"),
          startDate: field("startDate"), endDate: field("endDate") || null, interval: choice("interval", recurrenceIntervals),
          windowDays, businessDayRule, amount: choice("kind", ["payment", "income"]) === "payment" ? -value : value, categoryId: field("categoryId") || null });
        break;
      }
      case "recurring-toggle":
        toggleRecurringCash(database, field("id"), choice("active", ["true", "false"]) === "true");
        break;
      case "recurring-resolve": {
        const existingTransactionId = field("existingTransactionId") || undefined;
        if (existingTransactionId) {
          resolveRecurringCash(database, field("id"), field("dueDate"), undefined, undefined, existingTransactionId);
        } else {
          const actual = field("amount") ? expressionAmount(field("amount")) : undefined;
          resolveRecurringCash(database, field("id"), field("dueDate"), field("skip") === "true" ? undefined : required("date", "a transaction date"), actual);
        }
        break;
      }
      case "reconcile-account":
        reconcileAccount(database, { accountId: field("accountId"), date: field("date"), balance: amount(field("balance")),
          clearedIds: form.getAll("clearedId").map(String), uncheckedIds: form.getAll("uncheckedId").map(String) });
        break;
      case "loan":
        sqlite.transaction(() => {
          createUtang(database, { contactId: contact(), title: required("title", "a loan title"), direction: choice("direction", utangDirections),
            principal: amount(field("amount")), date: field("date"), dueDate: field("dueDate"), notes: field("notes"), accountId: field("accountId") });
        }).immediate();
        break;
      case "repay":
        logUtangPayment(database, { recordId: field("id"), date: field("date"), amount: amount(field("amount")), notes: field("notes"), accountId: field("accountId") });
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
        if (holidayCountry !== existing.holidayCountry ||
          (holidayCountry === "JP" && (field("refreshHolidays") === "on" || !publicHolidays.length))) {
          const calendar = await loadPublicHolidays(holidayCountry, {
            cachedJapanDates: existing.holidayCountry === "JP" ? publicHolidays : [],
          });
          publicHolidays = calendar.dates;
          if (calendar.usedOfflineJapanCalendar) {
            const lastYear = publicHolidays.at(-1)!.slice(0, 4);
            message = `Saved using offline Japan holiday dates through ${lastYear}. The Cabinet Office feed was unavailable.`;
          }
        }
        saveSettings(database, { paydayDay: Number(field("paydayDay")), weekendRule: choice("weekendRule", weekendRules),
          currencySymbol: field("currencySymbol"), currencyDecimals: Number(field("currencyDecimals")), timeZone: field("timeZone"),
          holidayCountry, publicHolidays,
          holidayRule: form.has("holidayRule") ? choice("holidayRule", holidayRules) : undefined,
          holidays: form.has("holidays") ? field("holidays").split(/[\s,]+/).filter(Boolean) : undefined },
          undefined, field("cycleScope") === "all" ? "all" : "transition");
        break;
      }
      case "category-rule": {
        const rolloverMode = choice("rolloverMode", rolloverModes);
        const fundingGoalType = choice("fundingGoalType", fundingGoalTypes);
        const isFixedBill = field("isFixedBill") === "on";
        saveCategoryRule(database, { categoryId: field("categoryId"), rolloverMode,
          sweepTargetId: rolloverMode === "sweep_to_category" ? required("sweepTargetId", "a sweep target") : null,
          fundingGoalType, fundingGoalAmount: fundingGoalType === "none" ? null : amount(field("fundingGoalAmount")),
          fundingTargetDate: fundingGoalType === "target_by_date" ? required("fundingTargetDate", "a target date") : null,
          isFixedBill, dueDay: isFixedBill && field("dueDay") ? Number(field("dueDay")) : null });
        break;
      }
      case "account": {
        const opening = field("openingAmount");
        createLedgerAccount(database, { name: required("name", "an account name"),
          type: choice("type", accountTypes), onBudget: field("scope") === "on" },
          opening ? { date: field("openingDate"), amount: amount(opening) } : undefined);
        break;
      }
      case "sidebar-group-create":
        saveSidebarGroup(database, field("name"));
        break;
      case "sidebar-group-rename":
        saveSidebarGroup(database, field("name"), required("id", "an account group"));
        break;
      case "sidebar-group-move":
        reorderSidebarGroup(database, field("id"), choice("direction", ["up", "down"] as const));
        break;
      case "sidebar-group-drop":
        reorderSidebarGroup(database, field("id"), { targetId: required("targetId", "a group to drop beside"), after: field("after") === "true" });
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
        db.insert(categoryGroups).values({ id: randomUUID(), name: required("name", "a group name"), isIncome: field("isIncome") === "on" }).run();
        break;
      case "category": {
        const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, field("groupId"))).get();
        if (!group) throw new RangeError("Choose a category group.");
        db.insert(categories).values({ id: randomUUID(), name: required("name", "a category name"), groupId: group.id, isIncome: group.isIncome }).run();
        break;
      }
      case "payee-rule": {
        const payeeId = field("payeeId");
        const categoryId = field("categoryId");
        if (!db.select().from(payees).where(eq(payees.id, payeeId)).get()) throw new RangeError("Choose a payee.");
        if (categoryId) db.insert(payeeRules).values({ payeeId, categoryId }).onConflictDoUpdate({ target: payeeRules.payeeId, set: { categoryId } }).run();
        else db.delete(payeeRules).where(eq(payeeRules.payeeId, payeeId)).run();
        break;
      }
      default: throw new RangeError("Choose a supported action.");
    }
  } catch (error) {
    if (error instanceof RangeError) return { error: error.message };
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code.startsWith("SQLITE_CONSTRAINT")) return { error: "Check the selected values and required fields." };
    console.error(error);
    return { error: "The change could not be saved. Please try again." };
  }
  revalidatePath("/", "layout");
  return message ? { success: true, message } : { success: true };
}
