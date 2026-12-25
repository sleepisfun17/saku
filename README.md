<p align="center">
  <img src="public/icons/saku-192.png" alt="Saku icon" width="72" height="72" />
</p>

<h1 align="center">Saku</h1>

<p align="center">
  Self-hosted &amp; desktop personal envelope budget built around payday.<br />
  <a href="https://github.com/sleepisfun17/saku/releases/latest">Latest Release</a> ·
  <a href="docs/getting-started.md">Getting Started</a> ·
  <a href="docs/deployment.md">Self-Hosting</a> ·
  <a href="docs/migration-and-backups.md">Actual Migration &amp; Backups</a>
</p>

<p align="center">
  <img src="docs/screenshots/budget.png" alt="Budget page showing envelopes for one pay cycle" width="860" />
</p>

| Transactions | Analytics (dark) |
| --- | --- |
| ![Transactions ledger](docs/screenshots/transactions.png) | ![Analytics page in the dark theme](docs/screenshots/analytics-dark.png) |

## See it work

**Give every yen a job.** Fill your envelopes until nothing is left over.

<img src="docs/screenshots/fill.webp" alt="Typing amounts into envelopes until the available money reaches zero" width="720" />

**One receipt, two categories.** Type one part and Saku works out the rest.

<img src="docs/screenshots/split.webp" alt="Splitting a supermarket receipt between groceries and household items" width="720" />

**See every bill, month by month.** Turn the page, or click a day to see what is due.

<img src="docs/screenshots/calendar.webp" alt="Turning the pages of the bill calendar and opening one day" width="720" />

<sub>Screenshots and clips use a made-up household.</sub>

## Download

Saku has a Windows desktop app that runs on your own computer with nothing to set up. Your budget stays on that computer. The interface is available in English and Indonesian. Get it from the [latest release](https://github.com/sleepisfun17/saku/releases/latest):

- **`Saku-Setup-<version>.exe`** installs Saku with a Start menu entry and updates itself. Choose this for everyday use.
- **`Saku-<version>-portable.exe`** runs without installing. Choose this to try Saku out.

Then follow [Getting started](docs/getting-started.md). The app is unsigned for now, so Windows may ask you to choose **More info → Run anyway**.

- [Getting started](docs/getting-started.md) for installing the app and setting up your first budget
- [Deploy on Windows, Linux, or Docker](docs/deployment.md) to self-host Saku. It has no built-in sign-in, so keep a self-hosted instance private
- [Move from Actual Budget, verify an import, or restore a backup](docs/migration-and-backups.md)

## Budget by payday

Each pay cycle starts on the effective payday and ends the day before the next one. A configured day beyond the end of a month clamps to its last day. Saku applies the weekend rule first, then any holiday adjustment. Japan and Indonesia have national holiday calendars. You can add employer or bank closures in Settings and select the currency independently. [Japan holiday source](https://data.e-gov.go.jp/data/dataset/cao_20190522_0002/resource/d9ad35a5-6c9c-4127-bdbe-aa138fdffe42) · [Indonesia 2026 holiday source](https://jdih.kemnaker.go.id/asset/data_puu/2025kb002.pdf) · [Indonesia 2027 holiday source](https://data-jdih.menpan.go.id/dokumen/2026skb002.pdf)

Refresh Japan’s calendar from Settings when the Cabinet Office publishes new dates. Saku uses saved and bundled dates when the feed is unavailable. Add employer-specific closures such as Indonesian *cuti bersama* in Settings if they affect your payday.

| Budget view | Use it to |
| --- | --- |
| **Pay cycles** | Assign funds and review category activity and balances for 1–12 pay cycles side by side, with **Compact / Comfortable** row density. |
| **Calendar months** | Compare 1–12 calendar months and their original Actual allocations against the matching pay cycles. |

Select an **Activity** amount to open the transactions behind it. **Available to budget** is the on-budget account balance at the end of the selected period minus the closing envelope balances. Cycle and calendar views can show different values because they cover different dates. [Steps to reconcile an import](docs/migration-and-backups.md#verify-the-import)

Saved periods remain available. Navigation into blank periods is limited to a planning window around the current cycle, dated transactions, and funding goals.

Choose how each envelope handles leftovers at payday. Carry its balance forward, reset it to zero, or sweep a positive remainder into another category. Set funding goals or recurring bill due days per category. **Budget shortcuts** can fund goals from available money or copy positive assignments into unassigned envelopes from the previous cycle.

When changing your payday, Saku normally updates the current cycle’s end and future dates. Choose **All cycles, including past cycles** to rebuild the history too. Existing assignments stay attached to their pay cycles, and activity is recalculated using the new dates.

## Manage accounts, cash flow, and debts

| Workspace | What you can do |
| --- | --- |
| **Transactions** | Record inflows, expenses, transfers, and splits. Import CSV, OFX, or QFX statements, set payee rules, and reconcile an account against a statement date and balance. |
| **Forecast** | Compare today’s recorded and cleared balances with the bank, then see the projected end-of-cycle balance and the lowest cash balance before payday. Future-dated transactions and scheduled entries count toward the projection. Use the what-if field to see when extra spending would cause a shortfall. |
| **Recurring schedule** | Plan payments or income weekly, monthly, every 2 months, yearly, or each payday. An occurrence affects the forecast until you record or skip it. A monthly or 2-month schedule can have a different amount each month, filled from your past payments. Budget then shows how much to set aside each payday. |
| **Bills** | See every scheduled payment across accounts on a monthly calendar, with what is left to pay this month and before payday. |
| **Utang** | Track what each person owes you, what you owe, and partial or full repayments. Link a wallet transaction when money changes hands. For accounts dedicated to one debt, use **Settings → Accounts → Track as Utang** to derive the debt and repayment history from the ledger. |
| **Analytics** | Review income, spending by category, and cash-flow trends across recent pay cycles. |

Import statements one account at a time. CSV needs a `Date` column and a signed `Amount` column or separate `Debit` and `Credit` columns, with English, Indonesian, or Japanese headers. Commas, semicolons, and tabs all work, as do lines above the header. If every date could be read as day/month or month/day, Saku uses the date format from Settings or asks you to choose one. Optional `Payee`, `Memo`, and `ID` columns help match entries and avoid duplicates. Review matches in the preview before importing.

Use **Organize accounts** to group and reorder the account sidebar. The appearance control beside the Saku logo switches between System, Light, and Dark, and the button next to it switches between English and Indonesian.

## Self-hosting and backups

Run Saku directly on Windows or Linux, or use Docker Compose. Saku is single-user and has no built-in sign-in. For access from another device, use a private, authenticated HTTPS endpoint such as Tailscale Serve. [Deployment guide](docs/deployment.md)

To install the production app on a phone or desktop, open it over HTTPS or localhost and use your browser’s install option. The installed app needs a connection to your Saku server.

Use **Settings → Budget backups → Download Saku backup** to save a portable snapshot. The same page can restore a snapshot when you move Saku or need to recover a budget. [Backup and restore guide](docs/migration-and-backups.md#back-up-or-move-saku)

## Development

### Run from source

Install Node.js 26 and Git, then start a local instance.

```sh
git clone https://github.com/sleepisfun17/saku.git
cd saku
npm ci
npm run dev
```

Open [Saku on localhost:3211](http://localhost:3211). Saku starts with an empty SQLite database at `./data/budget.db`. To explore with sample data, run `npm run db:seed` against an empty database before entering or importing your own data. Set the `SAKU_DB_PATH` environment variable to give a test instance its own SQLite file.

1. Open **Settings → Pay cycles and currency** to choose your payday, time zone, holiday calendar, and currency. The default is the 25th, Asia/Tokyo, whole yen, and no weekend shift. Setting the currency symbol to `Rp` or `IDR` formats and parses amounts using Indonesian dot grouping (`Rp3.400.000`). Set decimal precision before entering or importing money.
2. Add accounts and opening balances, then create categories for your spending and savings. If you already use Actual Budget, start with the [migration guide](docs/migration-and-backups.md).
3. Open **Budget** and assign money to your envelopes. Use **Forecast** to see how bills and other future entries affect a particular account before payday. The Budget page also shows a setup checklist, and the in-app **Guide** explains each idea.

### Checks and build

```sh
npm test
npm run typecheck
npm run build
```

Saku uses Next.js App Router, TypeScript, and Tailwind CSS. Drizzle and `better-sqlite3` handle storage, TanStack Table powers the ledger, and Recharts renders analytics.

- [`src/app`](src/app) contains pages and API routes.
- [`src/domain`](src/domain) contains the payday, envelope, money, and import logic.
- [`src/db`](src/db) contains the schema and database workflows. Run `npm run db:generate` after schema changes. Saku applies the [committed migrations](drizzle) when it opens the database.
- [`scripts`](scripts) contains deployment and service launchers. Use `npm run deploy:build` to stage the standalone production runtime.

### Release the desktop app

`desktop/` wraps the standalone server in an Electron app for Windows. To publish a version:

1. Bump `version` in `desktop/package.json`, for example to `0.1.3`, and commit it to `main`.
2. Push a matching tag: `git tag -a v0.1.3 -m "Saku 0.1.3"` then `git push origin v0.1.3`.

The **Build Windows Desktop App** workflow runs the tests, then builds the installer and portable app and attaches them to the GitHub release along with `latest.yml` and the `.blockmap` files, which installed copies use to update themselves. It fails if the tag and the version differ. To change the app icon, edit `scripts/generate-icons.mjs` and run `npm run icons`.

Store money as integer minor units and anchor budgeting logic to payday cycles. Run Vitest and TypeScript checks after changing domain logic or the schema. [Project rules](AGENTS.md)

## License

[MIT](LICENSE)
