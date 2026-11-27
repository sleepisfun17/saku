# Saku

Saku is a self-hosted, single-user envelope budget with payday cycles, an account ledger, and personal lending and borrowing. It stores its data in `./data/budget.db`.

## Run locally

Use Node.js 24 LTS.

```sh
npm ci
npm run dev
```

Open [Saku on localhost](http://localhost:3211). A new database starts empty. Run `npm run db:seed` against an empty database if you want sample accounts, budgets, and loans. Set `SAKU_DB_PATH` to use a different database file.

The default payday is the 25th with no weekend shift, using the Asia/Tokyo time zone and whole yen. Change these under **Settings**. By default, changing payday adjusts the current cycle's end and future boundaries. Choose **All cycles, including past cycles** to rebuild all dates with the saved schedule. Reports then use the new date ranges and existing allocations stay attached to their pay cycles. Currency precision is locked once you record a monetary amount.

Use **Appearance** beside the Saku logo to switch between System, Light and Dark.

Use **Forecast** to compare a bank balance with today’s recorded and cleared balances. Future-dated ledger entries and scheduled cash activity project the selected account through the end of its current pay cycle. **Safe to spend before payday** uses the lowest projected cash balance. The what-if field shows the effect of extra spending and flags the first projected shortfall.

Select one account in **Transactions** to see its running balance. Open **Reconcile** to enter a statement date and balance, match transactions, and save the check when the difference reaches zero.

- **Forecast → Recurring schedule** supports weekly, monthly, and every-payday payments or income. Each occurrence affects your forecast until you record it or skip it. Pause a schedule to remove its unresolved occurrences from the projection.
- **Transactions → Import statement** previews CSV, OFX and QFX files for one account at a time. CSV dates use `YYYY-MM-DD` with signed `Amount` or separate `Debit` and `Credit` columns. Optional `Payee`, `Memo` and `ID` columns help match and deduplicate entries. Review suggested matches before importing, and use the same file format for overlapping statements.
- **Budget → Budget shortcuts** funds goals in envelope order up to Available to budget, or copies positive assignments from the previous cycle into unassigned envelopes.
- **Settings → Budget backups** downloads a Saku JSON snapshot and can restore it on a compatible Saku version. Restoring replaces the current budget after preview and typed confirmation.
- **Analytics → Pay cycle trends** compares the latest 3, 6 or 12 pay cycles through the selected cycle, using their actual dates.
- **Settings → Pay cycles and currency** accepts custom holiday dates and can shift a holiday payday to the previous or next business day. Saku applies the weekend rule first. Choose **All cycles, including past cycles** to apply the holiday calendar to past cycle boundaries.

For an account dedicated to one debt, use **Settings → Accounts → Track as Utang** and choose the contact and direction. Utang reads the balance and repayment history from the ledger. Negative account balances represent money borrowed, and positive balances represent money lent. Log a repayment from Utang to post the transfer between the dedicated account and the wallet or bank account that handled the payment.

## Run with Docker

Create `./data` first, then run `docker compose up --build -d`. Compose binds to `127.0.0.1:3211` by default and keeps the database in the `./data` mount. Set `SAKU_PORT` to choose another host port. Set `SAKU_UID` and `SAKU_GID` to your host user's IDs if the bind mount is owned by a user other than `1000:1000`.

For access from other devices, put Saku behind a private, authenticated HTTPS reverse proxy and preserve the request host. Saku assumes the person with network access is the budget owner. An HTTPS deployment or localhost supports browser installation. The standalone app requires a connection to the Saku server to read or change budget data.

## Import an Actual Budget backup

Set currency precision under **Settings** before entering or importing amounts. Then go to **Settings → Import Actual backup**, choose the exported ZIP, preview the affected rows, and commit the import. Actual amounts are stored in hundredths. Saku keeps them exact at two decimal places and rounds half away from zero when reducing precision. It distributes split rounding differences where possible while preserving linked transfer amounts. The preview reports unbalanced splits already present in the backup.

Each source budget month maps to the Saku pay cycle for that month's scheduled payday. A weekend shift can place that payday in an adjacent month. Saku applies its own category rollover rules to those allocations. Re-imports add new source rows and preserve previously imported entries and any local edits to them.

Actual allocations tied to income or missing categories are available under **Imported allocation references** on the import page. Saku keeps their original amounts and links them to pay cycles for reference. Only expense allocations fund envelopes. If an earlier version skipped these rows, preview and import the same ZIP again to recover them.

## Development checks

```sh
npm test
npm run typecheck
npm run build
```

Generate new migrations with `npm run db:generate`. The app applies committed migrations when it opens the SQLite database.
