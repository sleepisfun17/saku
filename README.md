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
- **Settings → Pay cycles and currency** can shift a holiday payday to the previous or next business day. Japan loads the Cabinet Office’s public calendar and uses saved dates and the included 1955–2027 calendar if the feed is unavailable. Refresh Japan’s dates from Settings when new years are published. Indonesia includes 2026–2027 national holidays. Add employer or bank closures separately, including any Indonesian cuti bersama your employer observes. Saku applies the weekend rule first. Choose **All cycles, including past cycles** to apply the holiday calendar to past cycle boundaries. [Japan Cabinet Office](https://data.e-gov.go.jp/data/dataset/cao_20190522_0002/resource/d9ad35a5-6c9c-4127-bdbe-aa138fdffe42) · [Indonesia 2026](https://jdih.kemnaker.go.id/asset/data_puu/2025kb002.pdf) · [Indonesia 2027](https://data-jdih.menpan.go.id/dokumen/2026skb002.pdf)
- Choose a JPY, IDR, USD, or EUR currency preset independently of the holiday calendar. The preset sets the symbol and decimal places for a new budget. Changing the symbol changes how the existing amounts are displayed. Currency precision stays locked once you enter amounts.

For an account dedicated to one debt, use **Settings → Accounts → Track as Utang** and choose the contact and direction. Utang reads the balance and repayment history from the ledger. Negative account balances represent money borrowed, and positive balances represent money lent. Log a repayment from Utang to post the transfer between the dedicated account and the wallet or bank account that handled the payment.

## Run directly on a home server

Use Node.js 24 LTS. From the Saku checkout on the server, install the dependencies, build the standalone server, and start it in the foreground to verify it works.

```sh
npm ci
npm run deploy:build
npm run deploy:start
```

The production launcher listens on `127.0.0.1:3211` and stores the database in `data/budget.db` under the checkout. To pick a different port or database location, create `.env.saku` in the checkout with `SAKU_PORT` or `SAKU_DB_PATH`. Relative database paths resolve from the checkout. Stop the foreground server with Ctrl+C before starting it under a service manager.

### Publish from `C:\DEV` to `C:\Apps` on Windows

Clone Saku into `C:\DEV\saku` and double-click `scripts\deploy-windows.bat`. On an existing checkout, run `git pull --ff-only` once to get the launchers.

| Launcher | Action |
| --- | --- |
| `scripts\deploy-windows.bat` | Build and deploy the current checkout. |
| `scripts\update-windows.bat` | Pull the latest changes, then build and deploy. |
| `scripts\publish-windows.bat` | Publish an already-built runtime. |
| `scripts\install-windows-task.bat` | Register the startup task for an already-built runtime. |

The launchers open PowerShell 7 and keep the window open when double-clicked. They also accept the corresponding PowerShell script's arguments, such as `scripts\deploy-windows.bat -UseExistingBuild`.

The script finds Node.js and its bundled npm even if the standard installation folder is missing from PATH. If it cannot find them, it downloads a checksum-verified Node.js 24 LTS ZIP into `C:\Apps\Saku\toolchain`. It then installs dependencies, builds and publishes Saku, and sets `SAKU_PORT=7140` if the published `.env.saku` has no port setting yet. On the first install, approve the Windows administrator prompt using the same account that launched the deploy. The task runs Saku with limited privileges. The script checks that the app responds before finishing. If publishing completed but startup registration failed, retry with `.\scripts\deploy-windows.ps1 -UseExistingBuild` to reuse the already-built runtime without reinstalling dependencies or rebuilding.

The published database defaults to `C:\Apps\Saku\data\budget.db`. Restore your existing budget from a Saku backup after the first launch. For updates, use `scripts\update-windows.bat`. It builds before stopping the Saku task and preserves the published settings and database across updates.

Use `-Destination` for a different app folder or `-Port` for a different initial port. To use your own service manager, stop the existing Saku process, run the deploy script with `-PublishOnly`, then point your manager at `node C:\Apps\Saku\runtime\scripts\start-production.mjs`.

### Start at boot

- **Linux with systemd**. Run `bash scripts/install-linux-service.sh` as the account that owns the checkout. Run `loginctl enable-linger` for that user to start the service at boot and keep it running after logout. Use `systemctl --user status saku.service` to check it and `journalctl --user -u saku.service` for logs.
- **Windows**. From PowerShell under the account that owns the checkout, run `./scripts/install-windows-task.ps1`. Use an elevated PowerShell session if Task Scheduler requires it. The task runs at startup with limited privileges under that account. Keep the checkout, Node executable, and database on a local disk accessible to the task. Check it with `Get-ScheduledTaskInfo -TaskName Saku`.
- **Existing service manager**. Point it directly at `node /absolute/path/to/saku/scripts/start-production.mjs`. Use your installed Node executable and an account with write access to the database directory.

### Connect through Tailscale

With Tailscale running on the home server, check `tailscale serve status`. If the root HTTPS endpoint is available, run `tailscale serve --bg 3211`. If another app uses the root endpoint on port 443 and 8443 is free, use `tailscale serve --bg --https=8443 3211`. Use your configured `SAKU_PORT` in place of `3211` if you changed it. On your phone or desktop, connect to Tailscale and open the HTTPS URL printed by Serve. Restrict the endpoint to your account in the tailnet policy if you share the tailnet. [Tailscale Docker and local proxy guide](https://tailscale.com/docs/solutions/host-private-server-docker) · [Serve CLI reference](https://tailscale.com/docs/reference/tailscale-cli/serve)

To move an existing Saku budget, use **Settings → Budget backups** to download it from your current instance and restore it on the home server. Check the current cycle and main account balances before switching devices over to the new URL.

For manual updates, download a backup, stop the service, pull the new code, then run `npm ci` and `npm run deploy:build` again. If you publish to a separate folder, run the publish script before starting the existing service. On Linux use `systemctl --user stop saku.service` and `systemctl --user start saku.service`. On Windows use `Stop-ScheduledTask -TaskName Saku` and `Start-ScheduledTask -TaskName Saku`.

## Run with Docker

Create `./data` first, then run `docker compose up --build -d`. Compose binds to `127.0.0.1:3211` by default and keeps the database in the `./data` mount. Set `SAKU_PORT` to choose another host port. Set `SAKU_UID` and `SAKU_GID` to your host user's IDs if the bind mount is owned by a user other than `1000:1000`.

For access from other devices, put Saku behind a private, authenticated HTTPS reverse proxy and preserve the request host. Saku assumes the person with network access is the budget owner. An HTTPS deployment or localhost supports browser installation. The standalone app requires a connection to the Saku server to read or change budget data.

## Import an Actual Budget backup

Set currency precision under **Settings** before entering or importing amounts. Then go to **Settings → Import Actual backup**, choose the exported ZIP, preview the affected rows, and commit the import. Actual amounts are stored in hundredths. Saku keeps them exact at two decimal places and rounds half away from zero when reducing precision. It distributes split rounding differences where possible while preserving linked transfer amounts. The preview reports unbalanced splits already present in the backup.

Each source budget month maps to the Saku pay cycle for that month's scheduled payday. A weekend shift can place that payday in an adjacent month. Saku applies its own category rollover rules to those allocations. Re-imports add new source rows and preserve previously imported entries and any local edits to them.

Use **Budget → Calendar month** to compare with Actual before replacing an import. This read-only view calculates budgeted amounts, spending, carryover, and balances as if payday were the first day of every month. It shows the stored imported amounts and the matching payday cycle’s activity and available amounts beside the monthly values.

Actual allocations tied to income or missing categories are available under **Imported allocation references** on the import page. Saku keeps their original amounts and links them to pay cycles for reference. Only expense allocations fund envelopes. If an earlier version skipped these rows, preview and import the same ZIP again to recover them.

## Development checks

```sh
npm test
npm run typecheck
npm run build
```

Generate new migrations with `npm run db:generate`. The app applies committed migrations when it opens the SQLite database.
