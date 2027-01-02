# Saku UI Motion Plan

This document locks in the animation architecture, motion tokens, per-flow placements, and implementation phases for Saku, grounded in the 8 motion primitives defined in `AGENTS.md`.

---

## 1. Architecture & Library Decisions

* **Core Motion Library:** `motion` (`motion/react`), React 19 compatible.
  * Wrap the app shell in `<MotionConfig reducedMotion="user">` so `prefers-reduced-motion` is respected globally.
  * Use `<LazyMotion>` with `domAnimation` as the default bundle, loading `domMax` only where FLIP `layout` / `layoutId` animations are required.
* **Rolling Numbers:** Build a shared `<RollingMoney>` component wrapping `formatMoney` (exact minor-unit integers, `tabular-nums`, `en`/`id` locale support). Either implement via `@number-flow/react` (if cleaner with custom currency formatting) or a lightweight `motion`-based digit reel.
* **Reduced Motion Fallback:** In addition to `<MotionConfig reducedMotion="user">`, add a global `@media (prefers-reduced-motion: reduce)` rule in `src/app/globals.css` that disables spatial transforms/springs and falls back to simple `150ms` opacity fades (including `.panel:target` and Recharts `isAnimationActive`).

### Shared Motion Tokens (`src/components/motion.tsx`)

| Token | Value | Use Case |
| :--- | :--- | :--- |
| `SPRING_CONTROL` | `{ type: "spring", stiffness: 420, damping: 32, mass: 0.8 }` | Damped, non-bouncy spring for toggles, segmented controls, pills, drag handles |
| `EASE_OUT` | `[0.22, 1, 0.36, 1]` | Standard entrances (`180–220ms`) |
| `EASE_EXIT` | `[0.4, 0, 1, 1]` | Asymmetric exits (`120–150ms`) |
| `STAGGER_STEP` | `0.035` (`35ms`, capped at 6–10 items) | Setup checklist, loan cards, analytics bars |

---

## 2. Motion Placement by User Flow

### A. Global Shell, Modals & Overlays
*Files:* `src/components/shell.tsx`, `src/components/forms.tsx`, `src/components/custom-select.tsx`, `src/components/date-field.tsx`, `src/components/help-tip.tsx`, `src/components/theme-control.tsx`

* **Shared Element:** Sidebar active nav pill (`layoutId="nav-active"`) glides smoothly between routes.
* **Rolling Numbers:** Sidebar account balances in `.nav-accounts` roll subtly when updated by Quick Add or reconciliation.
* **Spring Physics + Asymmetric Exit:**
  * Shared `<Modal>` (`forms.tsx`): `200ms` ease-out scale (`0.97 → 1`) + backdrop fade in; `140ms` exit out.
  * Popovers (`CustomSelect`, `DateField`, `ThemeControl`, `HelpTip`): `160ms` in / `110ms` out.
* **Morph:** Shared `<ActionForm>` submit button transitions `idle` → `loading` (spinner) → `✓ saved` (`~350ms` confirmation before closing modals or settling).

### B. Budget / Paycheck Overview & Envelope Allocations
*Routes:* `/` (`src/app/page.tsx`), `/budget/activity` (`src/app/budget/activity/page.tsx`)  
*Components:* `src/components/budget-controls.tsx`, `src/components/density-control.tsx`, `src/components/setup-checklist.tsx`

* **Rolling Numbers (Scoped):**
  * **Top 4 hero metrics** (`Available to Budget`, `Income this cycle`, `Budgeted`, `Spent this cycle`) roll when switching pay cycles or updating allocations.
  * **Specific edited envelope row:** Only the envelope row currently being edited/allocated rolls its balance pill (plus group subtotal). All other envelope pills update **instantly** during cycle-stepping so scanning stays calm and fast.
* **Shared Element:** Sliding active indicator in `.budget-view-switch` (`Pay cycle` ↔ `Calendar`) and `.density-toggle` (`Compact` ↔ `Comfortable`).
* **Layout Animation:** Smooth reflow when dismissing `SetupChecklist`, toggling row density, or adding a new category/group.
* **Stagger:** Subtle `35ms` stagger on `SetupChecklist` steps and initial top 3 metric cards only (never on envelope table rows).
* **Morph:** `BudgetShortcuts`, `BudgetCreation`, and `RuleForm` submit buttons.
* **Budget Activity (`/budget/activity`):** Kept as a **standard route navigation** with a crisp `180ms` ease-out entrance on the activity panel.

### C. Transaction Ledger & Reconciliation
*Route:* `/ledger` (`src/app/ledger/page.tsx`)  
*Components:* `src/components/ledger/ledger.tsx`, `src/components/quick-transaction-form.tsx`, `src/components/reconcile-account.tsx`

* **Rolling Numbers:** Selected account header balance (`todayBalance` & `includingUpcoming`), and `Cleared total` / `Difference` inside `ReconcileAccount` as checkboxes are toggled.
* **Spring Physics:** `QuickTransactionForm` `.segmented-control` (`Expense` / `Income` / `Transfer`) active thumb; `.cleared-toggle` status pill press/check feedback; split-row chevron rotation.
* **Layout Animation + Asymmetric Exit:** Expanding/collapsing split transaction sub-rows (`.split-detail`), revealing/hiding `"Clear filters"` in `.ledger-toolbar`, and opening/closing the mobile transaction editor.
* **Morph:** `QuickTransactionForm` save button and `ReconcileAccount` `"Finish reconciliation"` button.

### D. Cash Forecast & Planned Bills
*Route:* `/forecast` (`src/app/forecast/page.tsx`)  
*Components:* `src/components/cash-forecast.tsx`, `src/components/forecast-controls.tsx`

* **Rolling Numbers:** The 4 forecast cards (`Ledger balance`, `Cleared balance`, `Projected end`, `Safe to spend`) plus live `Bank balance check` and `What-if spending` outputs.
* **Layout Animation + Asymmetric Exit:** `.forecast-alert` shortfall banner smoothly opens when a deficit is triggered and collapses quickly (`140ms`) when cleared; `.forecast-later` disclosures animate height smoothly.
* **Morph:** `RecordCashPlan` and `ResolveRecurringCash` submit buttons.

### E. Personal Loans (Utang)
*Route:* `/utang` (`src/app/utang/page.tsx`)  
*Components:* `src/components/utang-controls.tsx`

* **Rolling Numbers:** Top 3 summary metrics (`Owed to me`, `I owe`, `Net position`) and per-loan `remainingAmount` after recording a repayment.
* **Stagger + Layout Animation:** Contact loan panels (`.loans-list`) enter with a `35ms` stagger (capped at 6); `.payments` repayment history disclosure expands smoothly; status pill transitions cleanly (`open` → `partial` → `settled`).
* **Morph:** `NewLoan`, `Repayment`, and `Settle` modal submit buttons.

### F. Analytics & Cycle Reports
*Route:* `/analytics` (`src/app/analytics/page.tsx`)  
*Components:* `src/components/cash-chart.tsx`

* **Rolling Numbers:** Cycle `Income`, `Spending`, and `Ending balance` hero metrics when stepping through cycles.
* **Shared Element:** Sliding active pill on the `3 / 6 / 12 cycles` switcher.
* **Stagger:** `.category-meter-fill` bars animate width from `0%` with a `30ms` stagger (capped at 10 rows); Recharts `isAnimationActive` respects `prefers-reduced-motion`.

### G. Settings & Account Organization
*Route:* `/settings` (`src/app/settings/page.tsx`)  
*Components:* `src/components/account-organizer.tsx`, `src/components/settings-controls.tsx`

* **Layout Animation + Spring Physics:** `AccountOrganizer` list items smoothly reflow when reordered via drag-and-drop or up/down buttons.
* **Morph:** `CycleSettingsFields`, `AddAccount`, `PayeeRuleForm`, and `UpdateCheck` submit buttons.

---

## 3. Intentional Static Zones (Fast Data Entry)

These areas must stay **static / zero-latency** to preserve keyboard-first speed and visual calm:

* **Inline `AllocationCell` input (`src/components/budget-controls.tsx`):** Opening the input, typing, and pressing `Enter`/`Escape` must be instantaneous. Only the resulting balance numbers animate.
* **Non-edited envelope rows during cycle-stepping (`/`):** Instant updates when stepping between pay cycles.
* **Ledger inline entry row, live search & pagination (`src/components/ledger/inline-entry-row.tsx`, `ledger.tsx`):** No row stagger on the 35-row table when searching, sorting, or paging; `N` shortcut opens immediately.
* **Multi-Cycle Comparison Grid (`src/components/multi-cycle-budget.tsx`):** High-density 2–12 cycle spreadsheet stays static.
* **Bulk Import Workspaces (`/ledger/import`, `/settings/import`):** Review tables stay static; only the final import button morphs.
* **Backups & Guide (`/settings/backup`, `/guide`):** Static utility and reading pages (with reduced-motion guard on `.panel:target`).

---

## 4. Implementation Phases (Priority Order)

1. **[DONE] Phase 1.0 — Foundation:** Install `motion` (and optionally `@number-flow/react`), add `<MotionProvider>` (`LazyMotion` + `MotionConfig reducedMotion="user">`) in `src/app/layout.tsx`, create shared motion primitives/tokens (`src/components/motion.tsx`), and add reduced-motion CSS guards in `src/app/globals.css`.
2. **[DONE] Phase 1.1 — Rolling Numbers:** Implement `<RollingMoney>` and apply to `/` top 3 hero metrics + edited envelope row, `/forecast` metrics & what-if outputs, `/ledger` account header & reconciliation difference, `/utang` summary & loan balances, `/analytics` metrics, and sidebar account balances.
3. **[DONE] Phase 1.2 — Asymmetric Modals & Popovers:** Upgrade `<Modal>`, `CustomSelect`, `DateField`, `HelpTip`, and `ThemeControl` with damped entrances and fast (`110–140ms`) exits.
4. **[DONE] Phase 1.3 — Morphing Action Buttons:** Upgrade `<ActionForm>` submit button (`idle` → `loading` → `✓`) across all forms and modals.
5. **[DONE] Phase 1.4 — Shared-Element Pills & Spring Controls:** Add `layoutId` sliding pills (sidebar nav, budget view/density switches, analytics period switcher) and spring feedback on `QuickTransactionForm` segmented control and ledger `.cleared-toggle`.
6. **[DONE] Phase 1.5 — Layout Reflow & Scoped Stagger:** Added animated ledger split rows, forecast shortfall alert and expandable disclosures, layout reflow for account organizer ordering, `/budget/activity` `180ms` entrance, and capped staggers on setup checklist steps and loan panels. Analytics category meter staggering was already implemented with Phase 1.4. Mobile tables remain inside existing horizontal scroll containers; motion is limited to opacity/vertical displacement and height so it does not introduce horizontal overflow.

---

## 5. Phase 2 / Future Enhancements

* **[DONE] Shared-Element Slide-Over Drawer for Budget Activity:** Added an intercepting `/budget/activity` route for client navigation from the budget, with a right-side drawer, shared activity amount transition, Escape/backdrop/close handling, and a direct-load page fallback. The drawer exits quickly back to the budget; direct navigation and refresh keep the standard route page.

---

## 6. Verification Checklist

* `npm run typecheck` and `npm test` pass after each phase.
* Verify `prefers-reduced-motion: reduce` in browser DevTools replaces all spatial motion/springs/rolls with clean opacity fades or instant updates.
* Verify keyboard-first flows (`N` quick-add, `AllocationCell` Enter/Escape, Ledger inline entry Tab/Enter) have zero input lag.
