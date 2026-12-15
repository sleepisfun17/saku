# Roadmap

Open work only. Move an item out when it ships.

## Next: phone browser experience
Goal: quick checks and entries on a phone that feel like the desktop app, not a separate cut-down one.
- Bottom tab bar (Budget, Ledger, Forecast, Loans, More) with safe-area padding, plus thumb-reach Quick Add
- 44px touch targets; dialogs as bottom sheets
- Android Back closes the open dialog; focus trap and focus restore in `Modal`
- Tidier envelope and ledger rows without horizontal page scroll

## Later
- Optional motion polish listed in [plans/motion.md](plans/motion.md)
- Sign-in gate, only if Saku is ever exposed beyond LAN/Tailscale
- Prune old `.runtime-previous-*` and `.runtime-failed-*` folders during publish
