import type { AccountPickerGroup } from "@/db/accountSidebar";

export function AccountOptions({ groups, include }: {
  groups: AccountPickerGroup[];
  include?: (account: AccountPickerGroup["accounts"][number]) => boolean;
}) {
  return groups.map(({ id, label, accounts }) => {
    const options = include ? accounts.filter(include) : accounts;
    return options.length ? <optgroup key={id} label={label}>
      {options.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
    </optgroup> : null;
  });
}
