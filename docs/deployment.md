# Deploy Saku

[Back to the README](../README.md)

Saku runs directly on Windows or Linux and also ships with Docker Compose. The direct production launcher listens on loopback. Saku has no built-in sign-in and gives anyone who can reach it full access to the budget. Keep its port private and use an authenticated HTTPS proxy to reach it from other devices.

The `npm run dev` and `npm run start` commands also listen on `127.0.0.1` by default. To bind either command to a specific private interface, append `-- --hostname <private-address>`. Use `npm run deploy:start` for the standalone production runtime.

| Setup | Default local URL | Default database |
| --- | --- | --- |
| Windows deploy scripts | `http://127.0.0.1:7140` | `C:\Apps\Saku\data\budget.db` |
| Direct from a checkout | `http://127.0.0.1:3211` | `./data/budget.db` |
| Docker Compose | `http://127.0.0.1:3211` | `./data/budget.db` on the host |

## Windows home server

Install Git and PowerShell 7. From a PowerShell 7 window on the server, clone into `C:\DEV\saku` and deploy.

```powershell
New-Item -ItemType Directory -Path C:\DEV -Force | Out-Null
Set-Location C:\DEV
git clone https://github.com/sleepisfun17/saku.git
Set-Location .\saku
.\scripts\deploy-windows.bat
```

On the first deploy, approve the administrator prompt under the same Windows account if prompted. The installer publishes to `C:\Apps\Saku\runtime`, registers the `Saku` startup task with limited privileges, and checks the local URL. It uses an installed Node.js 22 or later and its bundled npm when available. Otherwise, it downloads a checksum-verified Node.js 24 LTS runtime into `C:\Apps\Saku\toolchain`.

| Batch launcher | When to use it |
| --- | --- |
| `scripts\deploy-windows.bat` | Deploy the current checkout. |
| `scripts\update-windows.bat` | Pull with a fast-forward, build, and deploy an updated checkout. |
| `scripts\publish-windows.bat` | Publish an already-built runtime to a separate directory. |
| `scripts\install-windows-task.bat` | Register the startup task for an already-built runtime. |

Run the launchers from a terminal or double-click them. They forward arguments to their PowerShell scripts. `-Destination` changes the publish directory and `-Port` sets the initial port. For an existing installation, edit `SAKU_PORT` in `C:\Apps\Saku\.env.saku` and restart the task. To use your own service manager, stop the existing runtime, deploy with `-PublishOnly`, and configure your manager to run `C:\Apps\Saku\runtime\scripts\start-production.mjs` using the full path to the Node executable.

### Update Windows

Download a Saku backup, then run the update launcher.

```powershell
Set-Location C:\DEV\saku
.\scripts\update-windows.bat
```

The script builds before stopping the managed task. The database and `.env.saku` live outside the published runtime and persist across updates. If the checkout predates the batch launchers, run `git pull --ff-only` once to get them.

If the Node.js executable changed since the last deploy, for example after a Node upgrade or switching versions with a version manager, the script asks for administrator approval to point the `Saku` task at the new executable. It does this before stopping the running task, so declining the prompt leaves the current version running. Over SSH or another session without a desktop, the prompt cannot appear: run the launcher from an Administrator PowerShell under the same Windows account instead.

The updater retains the previous runtime until the replacement passes its startup check. If startup fails, the script prints the retained runtime path. Check database compatibility before restarting an older runtime, since the replacement may already have migrated the database. Keep the pre-update backup available for recovery.

### Diagnose a Windows startup error

```powershell
Get-ScheduledTask -TaskName Saku
Get-ScheduledTaskInfo -TaskName Saku
Invoke-WebRequest http://127.0.0.1:7140/
```

- If registration or the Node update of the task was denied after a successful build, open PowerShell 7 as administrator under the intended Windows account and run `.\scripts\deploy-windows.bat -UseExistingBuild` from the checkout.
- If startup reports that the `better-sqlite3` binding is missing, run the current update launcher. It installs the native dependency and verifies that it loads in the staged runtime. Confirm the scheduled task uses the Node executable selected by deploy.
- If the task starts but the local URL fails, run the Node and launcher paths printed by the deploy error in a PowerShell window. Close any running Saku process on that port first, or set `SAKU_PORT` to a free test port in that window and open the corresponding URL to reproduce the error.

## Direct on Linux or another Node.js host

Use Node.js 26. Start the standalone production build from the repository checkout.

```sh
npm ci
npm run deploy:build
npm run deploy:start
```

Open the local URL to check the build, then stop the foreground server with Ctrl+C before handing it to a service manager. To change the port or database path, create `.env.saku` in the checkout. On Windows, the published copy reads it from the publish directory. Relative database paths resolve from the same directory as that file.

```dotenv
SAKU_PORT=3211
SAKU_DB_PATH=data/budget.db
```

On Linux with systemd, install the user service from the checkout as the account that owns the database.

```sh
bash scripts/install-linux-service.sh
loginctl enable-linger
systemctl --user status saku.service
```

`loginctl enable-linger` lets the service start at boot and stay up after logout. Access logs with `journalctl --user -u saku.service`. For a manual update, download a Saku backup, stop the service, run `git pull --ff-only`, `npm ci`, and `npm run deploy:build`, then start it again. For another service manager, point it at your installed Node executable and the absolute path to `scripts/start-production.mjs`.

## Docker Compose

From the checkout on a Linux Docker host, create the data directory and start the service.

```sh
mkdir -p data
docker compose up --build -d
docker compose logs --tail 100 saku
```

Compose mounts `./data` at `/app/data`. Use `SAKU_PORT` in the Compose environment or `.env` to change the host port. Keep the default loopback bind and ensure the data directory is writable by the container user. If it belongs to a different host user, set `SAKU_UID` and `SAKU_GID` to match that owner. Both default to `1000`.

To update, download a Saku backup, pull with `git pull --ff-only`, and run `docker compose up --build -d` again. The bind mount keeps the database across container replacements.

## Connect from another device

With Tailscale running on the server, check the existing routes with `tailscale serve status`. For a Windows deployment on port 7140, run Serve from an administrator console when the default HTTPS endpoint is free.

```powershell
tailscale serve --bg 7140
```

Use the configured Saku port for other deployments. If another app already uses the default endpoint, specify a free HTTPS port with `--https=<port>`. On Linux, run Serve through `sudo` when required. Connect the client device to Tailscale and open the HTTPS URL printed by Serve. Use the tailnet access policy to restrict it to your account if the tailnet is shared. [Tailscale Serve reference](https://tailscale.com/docs/reference/tailscale-cli/serve)

For another HTTPS proxy, restrict access to your account and preserve the original host and scheme so Saku can validate requests that change data. Once connected, use the browser’s install option to add Saku as a desktop or mobile app. The [Windows desktop app](getting-started.md#use-the-budget-on-your-own-server) can open the same address.

On a Windows home server where you also want direct LAN access alongside Tailscale without changing Saku's loopback bind, run `scripts/configure-windows-lan.ps1` as Administrator (see [Windows Home Server Deploy](windows-home-server-deploy.md#optional-lan-access-alongside-tailscale)). Keep the firewall rule scoped to your Private LAN subnet because Saku has no built-in sign-in.

### Allowed host names

Saku only answers requests for addresses it recognizes, so a website can't reach your budget by pointing its own domain at your server. IP addresses, `localhost`, single-word computer names, `*.local`, and Tailscale `*.ts.net` names work without setup. For any other domain, list the names in `.env.saku` (or the Compose `.env`), separated by commas, and restart Saku.

```dotenv
SAKU_ALLOWED_HOSTS=budget.example.com
```

This is not a sign-in. Anyone who can reach Saku at an allowed address still has full access.

## Receive receipts from another app

An app on the same host, such as PantryPulse, can read your accounts and categories and add receipts through `/api/bridge/metadata` and `/api/bridge/receipts`. The bridge is off until you set a token in `.env.saku` (or the Compose `.env`) and restart Saku. Use a long random value and give the other app the same one.

```dotenv
SAKU_BRIDGE_TOKEN=replace-with-a-long-random-value
```

The app sends it as `Authorization: Bearer <token>`. Each receipt needs a unique `externalId` with a prefix and a colon, such as `pantry-pulse:receipt:42`. Sending the same one again does not create a duplicate. The colon also keeps receipts from being removed along with an Actual import.

To avoid repeating something typed by hand, send `"onDuplicate": "ask"`. If the same account has the same amount within 3 days, Saku adds nothing and answers 409 with `"status": "possible_duplicate"` and the `matches`. Then send the receipt again with `"sameAs": "<id of the match>"` to use that transaction, or without `onDuplicate` to add the receipt anyway.

The token protects only these two addresses. It does not add a sign-in to the rest of Saku.

## Move a budget to this server

Download a backup from the current Saku instance, restore it on the new instance, then verify the active cycle and account balances before switching devices to the new URL. [Backup and restore steps](migration-and-backups.md#back-up-or-move-saku)
