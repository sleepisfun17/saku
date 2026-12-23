# Migrate and back up your budget

[Back to the README](../README.md)

Use an Actual Budget ZIP to bring historical data into Saku. Use a Saku JSON backup to move or recover a Saku budget.

## Import from Actual Budget

1. In Actual, use **Settings → Data → Export data** and save the ZIP. Saku accepts Actual ZIP exports up to 100 MB containing `db.sqlite` and `metadata.json`. [Actual Budget export instructions](https://actualbudget.org/docs/backup-restore/backup/)
2. In Saku, set decimal precision under **Settings → Pay cycles and currency**. Actual stores amounts in hundredths. Two decimal places preserve those amounts exactly. At lower precision Saku rounds half away from zero and previews affected amounts. Precision locks after you save monetary data.
3. Open **Settings → Import Actual backup** and choose **Preview backup**. Review the counts of records in the backup, the new records Saku will add, and any rounding notice or warnings about unbalanced source splits.
4. Select **Import backup**. Keep the ZIP so you can refer back to the original export.

Saku imports accounts, category groups, categories, payees, transactions, and budget allocations. Split and transfer links follow the source ledger. Each expense allocation maps to the pay cycle for its source month’s scheduled payday. A weekend or holiday shift can move that payday into a neighboring month.

Income transactions still contribute to available funds when they affect an on-budget account. Actual allocation rows tied to an income or missing category appear under **Imported allocation references** with their source amounts. Expense allocations fund envelopes. If an older Saku version skipped these references, re-import the same ZIP to recover them.

## Verify the import

Start by comparing a complete month from the export against the same month in Actual.

1. In Saku, open **Budget → Calendar month** and choose the matching month and year. For several months side by side, use **Multi-month**.
2. Compare **Available to budget** with Actual’s **To Budget** after assignments. Then compare **Budgeted**, category activity, and envelope balances. The single-month view also shows the original imported allocations and figures for the corresponding payday cycle.
3. If a category differs, select its **Activity** amount to check dates, split lines, refunds, and transfers across the on-budget boundary. Check whether the Actual data changed after the ZIP export.
4. Check ledger balances by account on the same date. For a current bank statement, use **Transactions → Reconcile** and match the cleared entries to the statement. Use **Forecast** to inspect future-dated entries separately from today’s balance.

Payday views use the saved payday boundaries and Saku’s category rollover rules. Calendar views use the first through last day of each month and preserve imported Actual rollover flags where available. Compare the same date range and review the rollover settings and import precision when investigating a difference.

## Re-import or replace Actual data

Re-importing uses Actual’s record IDs to recognize previously imported rows. New rows and missing import references or rollover flags can be added. Existing amounts, transactions, and local edits stay in place.

Use **Compare with Actual** on **Settings → Import Actual backup** to review differences in transactions and monthly assignments between Saku and a fresh Actual ZIP export, and optionally apply selected changes.

Use **Remove Actual import** when you need to replace source rows that a re-import would keep.

1. Download a Saku backup.
2. Open **Settings → Import Actual backup → Remove Actual import** and choose **Preview removal**.
3. Review **Remove** and **Keep for Saku**. Saku keeps imported records that its own data still depends on, including transactions that contributed to saved reconciliations and their split or transfer links. Edits to rows marked for removal will be lost, and balances will recalculate.
4. Type `DELETE ACTUAL` and choose **Remove Actual data**.
5. Preview and import the fresh Actual ZIP. Repeat the comparison for the same calendar month.

## Automatic backups

A production server writes one snapshot a day, `auto-YYYYMMDD.db`, to a `backups` folder and keeps the newest 14. It checks at startup and every six hours. These are plain SQLite files: to restore one, stop Saku, replace `budget.db` with it (and delete `budget.db-wal` and `budget.db-shm`), then start Saku.

Before a restore or a budget reset, Saku also saves the current budget to the same folder as `pre-restore-<time>.json` or `pre-reset-<time>.json`, keeping the newest five of each. If that copy can't be written, the restore or reset stops. Restore these files from **Settings → Budget backups**.

On a published Windows install, set these in `.env.saku`:

- `SAKU_BACKUP_DIR`: another folder, such as a synced drive, so a copy survives a disk failure
- `SAKU_BACKUP_KEEP`: how many daily snapshots to keep

## Back up or move Saku

1. Go to **Settings → Budget backups → Download Saku backup**. Store the JSON file somewhere private. It contains your financial history and settings.
2. On the destination, use the current Saku release and open **Settings → Budget backups**. It accepts backups from any earlier release, and asks you to update if the backup came from a newer one.
3. Choose the JSON file (up to 128 MB) and select **Preview restore**. Review the record counts. Restoring replaces the full budget and settings on that instance.
4. Type `RESTORE` and choose **Replace budget from backup**.
5. Check the payday settings, active cycle, and account balances. Open Forecast or Utang if you use them and verify the entries you rely on before switching over.
