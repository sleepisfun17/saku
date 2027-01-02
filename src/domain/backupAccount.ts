type Account = { id: string; type: string; onBudget: boolean; closed: boolean };

/** Whether one account can pay what another is short of. A credit card runs below zero anyway, so neither side can be one. */
export function canBackUp(backup: Account, account: Omit<Account, "closed">) {
  return !backup.closed && backup.id !== account.id && backup.onBudget === account.onBudget && backup.type !== "credit_card" && account.type !== "credit_card";
}
