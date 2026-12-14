# Project Rules
- Store all monetary amounts as exact integers in base/minor units (never floats).
- Anchor all budget allocations, rollovers, and reports to `pay_cycles` (`start_date` to `end_date`), never calendar months.
- Include PWA support (`manifest.json` + icons) so the app installs as a standalone desktop/mobile window.
- Always run `npm test` (Vitest) and TypeScript typechecking after modifying domain logic or database schemas.

## UI Motion Vocabulary & Standards
When discussing or implementing UI animations, avoid generic "animate it" fades. Use these 8 purposeful motion primitives:

1. **Shared Element:** Tapped cards, envelopes, or summary rows expand seamlessly into their detail view/modal instead of hard-cutting.
2. **Spring Physics:** Damped, non-bouncy spring physics for interactive controls (toggles, switches, drag handles, drawers).
3. **Morph:** Smooth container/label transformation across button states (`idle` → `loading` → `✓ success`).
4. **Stagger:** Sequential `30–50ms` delay between list, card, or ledger rows entering the viewport (capped for long lists).
5. **Layout Animation:** Smooth positional reflow when sibling items slide into place after filtering, sorting, adding, or deleting.
6. **Rolling Numbers:** Vertical digit roll transitions when balances, envelope allocations, or totals update.
7. **Asymmetric Exit Animation:** Standard entrances use `~150–250ms` (`ease-out`); exit animations (closing sheets/modals) run faster (`~150ms`).
8. **Reduced Motion:** Respect `prefers-reduced-motion` by replacing spatial movement, zooms, and springs with simple opacity fades.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
