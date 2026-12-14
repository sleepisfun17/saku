import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BudgetDatabase } from ".";
import { exportBudgetBackup } from "./backup";
import {
  accountReconciliations,
  accounts,
  actualAllocationReferences,
  actualAllocations,
  budgetAllocations,
  categories,
  categoryGroups,
  categoryRuleHistory,
  categoryRules,
  contacts,
  cycleSettings,
  payCycles,
  payeeRules,
  payees,
  plannedCashEntries,
  recurringCashEntries,
  recurringCashResolutions,
  sidebarAccountGroups,
  statementMatches,
  transactions,
  utangAccountLinks,
  utangPayments,
  utangRecords,
} from "./schema";

export type ResetBudgetMode = "empty" | "keep_setup";

function savePreResetBackup(database: BudgetDatabase): string | null {
  const dbPath = database.sqlite.name;
  if (!dbPath || dbPath === ":memory:") return null;
  const backupsDir = join(dirname(dbPath), "backups");
  mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(":", "-").replace(/\.\d+Z$/, "Z");
  const backupPath = join(backupsDir, `pre-reset-${stamp}.json`);
  writeFileSync(backupPath, exportBudgetBackup(database), "utf8");
  return backupPath;
}

export function resetBudget(database: BudgetDatabase, mode: ResetBudgetMode): { backupPath: string | null } {
  const backupPath = savePreResetBackup(database);
  const { db, sqlite } = database;

  sqlite
    .transaction(() => {
      db.delete(utangPayments).run();
      db.delete(utangRecords).run();
      db.delete(utangAccountLinks).run();
      db.delete(contacts).run();
      db.delete(statementMatches).run();
      db.delete(accountReconciliations).run();
      db.delete(recurringCashResolutions).run();
      db.delete(recurringCashEntries).run();
      db.delete(plannedCashEntries).run();
      db.delete(actualAllocationReferences).run();
      db.delete(actualAllocations).run();
      db.delete(budgetAllocations).run();
      db.delete(transactions).run();

      if (mode === "empty") {
        db.delete(payeeRules).run();
        db.delete(payees).run();
        db.delete(categoryRuleHistory).run();
        db.delete(categoryRules).run();
        db.delete(categories).run();
        db.delete(categoryGroups).run();
        db.delete(accounts).run();
        db.delete(sidebarAccountGroups).run();
        db.delete(payCycles).run();
        db.delete(cycleSettings).run();
        db.insert(cycleSettings).values({ id: 1 }).run();
      }
    })
    .immediate();

  return { backupPath };
}
