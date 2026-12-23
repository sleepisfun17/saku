# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Saku is a single-user, self-hosted envelope budget built around payday (Next.js App Router + TypeScript + Tailwind v4, Drizzle on `better-sqlite3`). Requires Node ≥ 22 (CI uses 24).

## Project rules (from AGENTS.md)

- Money is always an exact integer in minor units — never floats.
- Budget allocations, rollovers, and reports are anchored to `pay_cycles` (`start_date`–`end_date`), never calendar months. (The calendar-month budget views are read-only comparisons derived from cycle data.)
- Keep PWA support working (`public/manifest.json` with `display: "standalone"`, icons, `public/sw.js`).
- After changing domain logic or the schema, run `npm test` and `npm run typecheck`.

## Commands

```sh
npm run dev                 # http://127.0.0.1:3211 (webpack, not turbopack)
npm test                    # vitest run (vitest.config.mts only maps "@/"; tests are colocated *.test.ts)
npx vitest run src/domain/money.test.ts          # single file
npx vitest run src/db/budget.test.ts -t "rollover"  # single test by name
npm run typecheck           # tsc --noEmit
npm run lint                # eslint . (flat config: Next core-web-vitals + typescript)
npm run db:generate         # drizzle-kit: generate a migration after editing src/db/schema.ts
npm run db:seed             # sample data; only into an empty database
npm run deploy:build && node scripts/smoke-production.mjs   # what CI verifies
npm run desktop:dev         # Electron wrapper (desktop/) around the staged standalone server
```

`SAKU_DB_PATH` selects the SQLite file (default `./data/budget.db`; `:memory:` for throwaway runs). `./data/budget.db` is the user's real budget — don't modify or delete it; point experiments at another path.

## Architecture

Three layers, dependencies flowing downward only:

- **`src/domain/`** — pure, DB-free logic with unit tests: `cycleEngine` (payday → cycle dates, weekend/holiday shifting, time-zone `localDate`), `envelopeEngine` (rollover modes, closing a cycle, available-to-budget, funding goals), `money` (parse/format/sum minor units with BigInt, plus an arithmetic expression parser for amount inputs), `cashForecast`, `utangEngine` (debts), `recurrence`, `bankStatement` (CSV/OFX/QFX), `actualImporter` (Actual Budget zip), `publicHolidays`/`japanHolidays`.
- **`src/db/`** — `schema.ts` plus workflow modules (`budget`, `ledger`, `cashForecast`, `reconciliation`, `utang`, `accountUtang`, `settings`, `backup`, `actualImport`, …). Every workflow takes a `BudgetDatabase` (`{ sqlite, db }`) as its first argument so tests can pass `openBudgetDatabase(":memory:")`. Multi-step writes use `sqlite.transaction(...)`.
- **`src/app/`** — server components call `budgetDatabase()` (lazy singleton) and the `src/db` workspace functions directly; there is no API layer for reads.

Key cross-cutting mechanics:

- **Database open/migrate**: `openBudgetDatabase` in `src/db/index.ts` sets pragmas (FKs, WAL), runs the committed `drizzle/` migrations on every open, and ensures the singleton `cycleSettings` row (id 1). Never hand-edit applied migrations; generate new ones. `next.config.ts` traces `drizzle/**` into the standalone build.
- **Pay cycles are materialized lazily**: `ensureCycleMonths` / `ensureCycleDates` extend the `payCycles` table contiguously backward/forward from existing rows, keyed by `nominalMonth` (`YYYY-MM`). Existing cycle boundaries are preserved when settings change unless the user rebuilds all cycles (`saveSettings`).
- **Currency precision**: `cycleSettings.currencyDecimals` defines the minor unit; `currencyScaleLocked` prevents changing it once money exists. Always parse through `parseMoney`/`parseMoneyExpression` with the settings' decimals.
- **Mutations**: almost all form writes go through one server action, `applyChange` in `src/app/actions.ts`, which dispatches on the form's `operation` field and calls `revalidatePath`. Client forms use the `useActionState` wrapper in `src/components/forms.tsx`. Add new mutations as a new `operation` case rather than new server actions.
- **File uploads** (Actual import, statements, backup restore) are API routes under `src/app/api/`, using the shared `upload.ts` helper (size limit + allowed fields) and a same-origin check.
- **i18n**: English and Indonesian dictionaries live in `src/i18n/index.ts`; `Messages` is derived from the `en` object, so `id` must supply every key or typecheck fails. Server components use `getMessages(await getServerLocale())` (cookie `saku-locale`); client components use the `LocaleProvider` context from `src/i18n/client.tsx`.

## Build and deployment

- `next.config.ts` uses `output: "standalone"` with `better-sqlite3` as an external package. `scripts/stage-production.mjs` copies the native SQLite addon and static assets into `.next/standalone`; `scripts/start-production.mjs` runs it.
- `scripts/smoke-production.mjs` (run in CI on Ubuntu, Windows, and Docker) asserts the root page `<title>` contains "Saku", `/manifest.json` has `display: "standalone"`, and the `/api/backup` download/preview round-trip works — keep these intact.
- `desktop/` is a separate npm package (Electron) that spawns the staged server on a free port near 3211; Windows packaging via `npm run desktop:build`.
- User-facing deployment and migration docs are in `docs/`.
