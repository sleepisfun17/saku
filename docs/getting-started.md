# Getting started with Saku

[Back to the README](../README.md)

Saku is a personal budget built around payday. You give each paycheck a job, one envelope at a time, and Saku shows what is left to spend until the next payday. This guide is for people who just want to use it. You do not need to know how to code.

## Install

### Windows desktop app

1. Open the [Saku releases page](https://github.com/sleepisfun17/saku/releases) and open the newest release.
2. Under **Assets**, download one of the two Windows files.

| File | Choose it when |
| --- | --- |
| `Saku-Setup-<version>.exe` | You want a normal install with a Start menu shortcut. The installer lets you choose the folder. |
| `Saku-<version>-portable.exe` | You prefer a single file you can run from anywhere, such as a USB drive, with nothing to install. |

3. Run the file you downloaded.

Saku is not signed with a paid publisher certificate yet, so Windows SmartScreen may show **Windows protected your PC** with an unknown publisher. If you trust the download, select **More info**, then **Run anyway**.

Unless you connect it to your own server, the app runs entirely on your computer. It has no account and no sign-in, and it does not send your budget anywhere. The only thing it asks the internet for is whether a newer Saku release exists on GitHub.

### Updates

- **Installed app:** Saku checks for a new release when it starts and every few hours, and downloads it in the background. When it is ready, Saku asks whether to restart now. If you choose **Later**, the update installs the next time you close Saku.
- **Portable app:** it can't replace itself, so it tells you once when a new version is out and offers to open the download page. Download the new portable file and run it instead of the old one. Your budget stays where it is.

Version 0.1.2 is the first with automatic updates. If you have 0.1.0 or 0.1.1, download and install the newest release once by hand.

### Where your data lives

Your whole budget is one file, `budget.db`. The desktop app keeps it in `%AppData%\saku-desktop`. Paste that path into the File Explorer address bar to open it.

The first time a new version of Saku starts, it copies your budget to the `backups` folder there before opening it, keeping the five most recent copies. To roll back an update, close Saku and copy one of those files over `budget.db`. Downloading your own backup is still a good habit. See [Back up your budget](#back-up-your-budget).

### Use the budget on your own server

If you already run Saku on a server, the desktop app can open that budget instead of the one on your PC.

1. In the app, open **Settings** and select **Change** under **Your budget**. If you don't see it, press **Alt** and choose **Saku**, then **Choose budget…**.
2. Choose **On my Saku server** and enter the address you use to open Saku in a browser.
3. Select **Connect**. The app remembers the server the next time you open it.

These are two separate budgets. Switching doesn't copy or delete anything, and you can switch back the same way. While connected, the app needs to reach the server, so it doesn't work offline.

### Self-hosting

If you want Saku on a home server, in Docker, or reachable from your phone, follow the [deployment guide](deployment.md) instead.

## Your first budget

The Budget page shows a **setup checklist** until you finish these five steps. The in-app **Guide** page explains each idea in more depth.

1. **Check your pay cycle and currency.** Open **Settings → Pay cycles and currency**. Saku starts with payday on the 25th, the Asia/Tokyo time zone, and whole yen, so you probably need to change something. Pick your payday, what to do when it falls on a weekend or holiday, your time zone, your currency, and the number of decimal places. Set the decimals before you enter any money. They lock once money is saved.
2. **Add your accounts.** In **Settings → Accounts**, add each bank account, wallet, or cash stash with its balance today as the opening balance. Accounts you budget from are **on budget**. Use **off budget** for money you only want to track, such as long-term investments.
3. **Create categories.** On the Budget page, add a group such as "Living", then add categories like Rent, Food, and Transport. Each category is an envelope.
4. **Assign money.** Select an amount in the **Budgeted** column and type how much each envelope should get from this paycheck. The **Available to budget** figure at the top shows what is still unassigned. Try to bring it to zero.
5. **Record a transaction.** Press **N** or use **Add transaction** to record something you spent or received. Its envelope balance updates straight away.

You can switch between **English** and **Indonesian**, and between **System**, **Light**, and **Dark** themes, using the controls beside the Saku logo in the sidebar.

Coming from Actual Budget? You can [import your accounts, categories, and history](migration-and-backups.md#import-from-actual-budget) instead of doing steps 2 and 3 by hand.

## Everyday use

- **Record.** Add transactions as they happen, or import a CSV, OFX, or QFX statement from your bank on the Transactions page. Saku previews matches so you do not enter anything twice.
- **Assign.** When money arrives, it appears in **Available to budget**. Give it a job. **Budget shortcuts** can fund goals or copy last cycle's assignments for you.
- **Check the forecast.** The Forecast page projects an account's balance to payday, counting scheduled bills and income. **Safe to spend** is the lowest balance you will reach before payday.
- **Reconcile.** Now and then, open an account in Transactions and choose **Reconcile**. Enter the statement date and balance from your bank and tick the transactions that appear on it. When the difference is zero, finish the reconciliation.
- **Payday.** A new pay cycle begins automatically. Each envelope follows its own leftover rule: carry the balance forward, reset it to zero, or sweep a positive remainder into another category.

## Back up your budget

Open **Settings → Backup & restore** and choose **Download Saku backup**. Keep the JSON file somewhere private, since it holds your financial history. To restore it, open the same page, choose the file, preview it, and confirm. Restoring replaces the budget on that copy of Saku. More detail is in the [backup and restore guide](migration-and-backups.md#back-up-or-move-saku).

## FAQ

### I use Actual Budget. Can I bring my data?

Yes. Export your data from Actual and import the ZIP in **Settings → Import Actual backup**. Set your payday and decimal places in **Settings** first so imported history uses your real pay cycles and amounts keep their precision. If you already imported with the default payday, change your payday in **Settings** with **Apply payday to → All cycles, including past cycles**. Actual assigns money by calendar month. Saku assigns it by pay cycle, so each month's assignments attach to the cycle that starts on that month's payday. The [migration guide](migration-and-backups.md#import-from-actual-budget) shows how to check that the numbers match.

### I get paid twice a month. Does Saku support that?

Not directly. Saku has one payday per month, and every pay cycle runs from that payday to the day before the next. If you are paid twice a month, set the payday to the paycheck that matters most and record the other one as income inside the cycle. It will appear in **Available to budget** when it arrives, and you can assign it then. Two paydays per month is not available as a setting.

### Can I change my currency later?

You can change the symbol at any time. When the symbol is `Rp`, `Rp.`, or `IDR`, Saku automatically formats amounts with Indonesian dot grouping (`Rp3.400.000`) and expects typed amounts in the same format (using a comma for decimals). The number of decimal places, though, locks as soon as any money is saved, because Saku stores amounts as exact whole numbers of the smallest unit. If you picked the wrong precision after entering money, you need to start a new, empty budget. Currency presets for yen, rupiah, and dollars in **Settings** set the symbol and decimal places together, so choose one before you enter anything.

### Where is my data, and is it private?

It is the `budget.db` file described above, on your own computer. Nothing is uploaded. Anyone who can open the file can read your budget, so protect your backups like any other financial document.

### Something looks wrong. Where do I start?

Open the in-app **Guide** from the sidebar.
