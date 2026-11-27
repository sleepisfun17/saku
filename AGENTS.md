# Project Rules
- Store all monetary amounts as exact integers in base/minor units (never floats).
- Anchor all budget allocations, rollovers, and reports to `pay_cycles` (`start_date` to `end_date`), never calendar months.
- Include PWA support (`manifest.json` + icons) so the app installs as a standalone desktop/mobile window.
- Always run `npm test` (Vitest) and TypeScript typechecking after modifying domain logic or database schemas.
