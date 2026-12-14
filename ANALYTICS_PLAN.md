# Analytics Page Plan

## Purpose

The Analytics page should help answer three practical questions for the selected **pay cycle**:

1. Did income cover spending, and what was the net cash flow?
2. How is spending moving through this cycle, without a payday income spike hiding ordinary expenses?
3. Which categories used the most money, and how does actual spending compare with their envelope allocations?

The 3 / 6 / 12 cycle view should then show whether those patterns are changing over time.

## Current Page and Pain Points

- The daily chart groups income, spending, and loan flow on one scale. A paycheck concentrated on one date can make ordinary spending bars hard to compare.
- Category bars are normalized to the largest category, so the largest bar always fills the track. The page does not explain each category's share of spending or compare it with its allocation.
- The page already has useful cycle totals and a comparison table, but the meaning of the page and the takeaway from each section are not explicit.
- The underlying query already returns daily flow, cycle income/spending/loan totals, category spending, envelope allocations, and 3 / 6 / 12 pay-cycle history. This proposal needs no schema change.

## Proposed Page Structure

### 1. Cycle Summary

Keep the selected-cycle context and show four concise measures:

- **Income**
- **Spent**
- **Net cash flow** = income − spent (integer minor units)
- **Ending on-budget balance**

Show savings rate as a secondary figure only when income is greater than zero: `net cash flow / income`. Format as a percentage; never use floating-point values for money. Explain that this is cycle cash flow, not a full net-worth measure. Loan activity remains visible in the detailed cash-flow view and cycle comparison.

### 2. Daily Spending (default)

Change the chart default to one spending series so payday income does not flatten everyday expenses. Add a compact view switch:

- **Spending** — daily spending bars, default.
- **Cumulative** — running spending through the cycle, with total cycle budget as a reference and a clearly labeled straight-line pacing guide. The guide is directional, not a forecast of when bills are due.
- **Cash flow** — income, spending, and loan flow together for users who want to inspect all daily movements.

Keep the pay-cycle date range on the X-axis. Hide the loan series in cash-flow view when the selected range has no loan activity. Tooltips should show the full date and exact formatted amounts. Keep reduced-motion behavior in place.

### 3. Envelope Group Spending

Replace the “largest category = 100%” scale with information that has a clear denominator:

- Show each category's amount and share of total spending.
- Show allocated amount and actual spent side by side, plus a small used-of-allocation bar.
- Flag categories whose envelope has no remaining available amount. Use the envelope's computed availability so carryover and rollover rules remain reflected; do not infer overspending solely from `spent > budgeted`.
- Add **Category / Group** grouping if it remains easy to scan on mobile.
- Make category rows link to the existing budget activity route with the selected cycle and category filter. Keep the current cycle label and return link context.

**Locked choice:** Show categories grouped under their envelope group by default. Keep the individual category amounts and activity links within each group.

Empty and zero-allocation states should explain what the values mean instead of rendering misleading full or zero bars.

### 4. Cycle Comparison (3 / 6 / 12)

- Keep cycle-based windows; do not switch to calendar months.
- Label chart points with readable pay-cycle labels rather than only raw start dates.
- Keep the comparison table as the accessible detailed view and include the existing income, spending, net flow, loan flow, and ending balance values.
- Add a small average row/summary for income, spending, and net flow over the selected visible cycles. Exclude cycles without usable data only if the query can identify that distinction reliably; otherwise state that the average includes every displayed cycle.
- Hide loan visualization when every displayed cycle has zero loan activity.

## Suggested Delivery Order

### Phase A — Make Existing Information Readable

**Status: Implemented.**

1. Added four cycle summary cards (income, spending, net flow, ending balance) with a secondary savings rate when income is present.
2. Made daily spending the default and added a Cash Flow switch.
3. Added clearer section guidance, localized pay-cycle labels, and hid the loan series when every value is zero.

### Phase B — Useful Category Decisions

**Status: Implemented.**

1. Added each category's share of cycle spending and allocation-versus-spending meter.
2. Added envelope available balance/status and links into filtered activity, with a return path to the selected Analytics cycle.
3. Grouped categories under their envelope group by default and kept the rows responsive for narrow screens.

### Phase C — Spending Pace and Trend Context

**Status: Implemented.**

1. Added cumulative spending with total allocated budget and a straight-line pacing guide, labeled as directional rather than bill-aware.
2. Added average income, spending, and net flow across all displayed cycles and retained the readable 3 / 6 / 12 pay-cycle labels.

## Guardrails

- Anchor all summaries and comparisons to the selected `pay_cycles` range.
- Store and calculate monetary values as exact integer minor units. Convert only for display or percentage presentation.
- Do not add schema or database migrations for this work; current budget query data appears sufficient.
- Keep dense cycle/table information usable on mobile; no animated horizontal movement or forced page overflow.
- Add or update English and Indonesian copy together.
- Preserve accessible chart labels/tooltips and provide a table or textual equivalent for key comparisons.

## Locked Decisions

- Use four cycle summary cards: **Income, Spent, Net Flow, Ending Balance**. Show savings rate as a secondary figure.
- Group category spending by **envelope group** by default, retaining category-level detail under each group.
- Include the cumulative spending pacing guide and explain that it is directional, not bill-aware.
- Debt/loan trend analysis is out of scope for this update.

