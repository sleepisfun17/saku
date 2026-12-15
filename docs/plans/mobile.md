# Phone experience plan

Target: Android. Adding expenses is the main job; checking envelopes and balances comes next. Desktop stays as it is.

| Phase | Change | Status |
| --- | --- | --- |
| 1. Getting around | Bottom bar (Budget, Transactions, Add, Accounts, More), bottom sheets, 44px controls, 16px inputs | Built, awaiting a try on the phone |
| 2. Adding an expense | Opens on the amount with a number keypad; Save stays above the keyboard | Next |
| 3. Checking envelopes | List of name and remaining balance; tap for details | |
| 4. Transactions | Date-grouped list instead of the wide table | |

- Use phases 1 and 2 for about a week before starting 3.
- Check that Android Back closes dialogs before building anything for it.
- Not planned: offline entry and swipe gestures.
- Phone access: `tailscale serve` publishes the server over HTTPS on port 7443, so Saku can be installed to the home screen.
