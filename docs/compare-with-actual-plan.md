# Plan: Compare with Actual

**Goal:** While testing Saku alongside Actual Budget, show every difference in transactions and assignments so they can be fixed on either side.

## Ground rules

- Saku only reads the exported ZIP and never writes anything back to Actual.
- **Compare** is read-only and repeatable.
- Saku data changes only when rows are ticked and **Apply** is clicked (after downloading a backup).
- Nothing is remembered between comparisons. A difference keeps showing until it is fixed, and no database schema change is required.

## Where it lives

A new **Compare with Actual** section on **Settings → Import Actual backup**.

## Filters

- Account
- Date range (default: last 3 months)

## Part A: Transactions

| Section | What it shows | Ticking (Saku only) |
|---|---|---|
| **Summary** | Per account: Saku balance vs Actual balance and the number of differences | — |
| **Changed** | Transactions in both apps that differ, side by side, with changed fields highlighted (date, amount, category, payee, notes, cleared) | "Use Actual's version" |
| **Only in Actual** | Transactions Saku doesn't have. Possible duplicates flagged when same account and amount appear within ±3 days | "Add to Saku", or "Same as this Saku transaction" (links `external_id`) |
| **Only in Saku** | Transactions entered in Saku, or deleted in Actual after importing | "Delete from Saku" |

- Splits are compared and fixed together with their lines.
- Transfers are compared and fixed together with their other side.
- **Locked rows** (shown, not tickable):
  - transactions in a reconciled period
  - transactions linked to schedules, loans (utang), or bank statement matches

## Part B: Assignments

Actual assigns per calendar month; Saku assigns per pay cycle (linked by cycle start month).

| Section | What it shows | Ticking (Saku only) |
|---|---|---|
| **Monthly totals** | Per month: Actual's total budgeted vs Saku's total assigned for the matching cycle | — |
| **Different amounts** | Per envelope, per month: Actual budgeted vs Saku's **Assigned** column, with difference | "Use Actual's amount" |
| **Envelope missing in Saku** | Actual has an amount budgeted, but Saku doesn't have the category yet | — (run Import first to add the category) |

- Envelope **Available** balances are excluded because month/cycle boundaries and rollover rules differ.
- Income categories and deleted-category allocations remain under "Imported allocation references".

## Apply safety

- The ZIP is uploaded again along with the selected ticks.
- Saku re-compares and refuses to apply if anything changed since the preview.
- All changes are applied in a single database transaction (all or nothing).
- After applying, the page re-compares and shows what remains.

## Build order

1. Comparison logic for transactions (unit tested: matching by `external_id`, changed fields, splits, transfers, rounding, deleted rows, duplicates within ±3 days).
2. Comparison logic for assignments (month-to-cycle link, Saku vs imported amounts, missing envelopes).
3. Read-only report UI with filters.
4. Ticking and Apply, with locked rows enforced on the server and re-compare digest check.
5. English and Indonesian translations, Guide section, and `docs/migration-and-backups.md` update.
6. Dry run against copies of real budget data and an Actual export.
