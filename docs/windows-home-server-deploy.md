# Windows Home Server Zero-Touch Deploy (SMB + SSH)

Reusable guide for building locally on a fast Windows PC and deploying to a Windows home server (LAN or Tailscale) without git push/pull or manual RDP restarts.

---

## 1. One-Time Server Setup (OpenSSH)

Run in **PowerShell as Administrator** on the home server:

```powershell
# 1. Install & start Windows OpenSSH Server (use dism.exe so it works in PS 7 too)
dism.exe /Online /Add-Capability /CapabilityName:OpenSSH.Server~~~~0.0.1.0
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic

# 2. Authorize your PC's public key (~/.ssh/id_ed25519.pub)
$key = "PASTE_YOUR_PUBLIC_KEY_HERE"
$authFile = "C:\ProgramData\ssh\administrators_authorized_keys"
Add-Content -Path $authFile -Value $key
icacls.exe $authFile /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
```

*(If the server account is not an Administrator, append the key to `C:\Users\<User>\.ssh\authorized_keys` instead.)*

---

## 2. One-Time PC Setup

1. Generate an SSH key if you don't have one yet:
   ```powershell
   ssh-keygen -t ed25519
   Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub
   ```
2. Test passwordless login (type `yes` on first connect):
   ```powershell
   ssh <ServerUser>@<ServerHost> "echo ok"
   ```
3. Copy `.env.publish.example` to `.env.publish` (gitignored) and fill in your server details:
   ```env
   SAKU_REMOTE_SHARE=\\MIRUKU-HP-SERVER\Apps\Saku
   SAKU_REMOTE_APP_DIR=C:\Apps\Saku
   SAKU_TASK_NAME=Saku
   SAKU_SSH_HOST=Personal@MIRUKU-HP-SERVER
   ```

---

## 3. Deploying Updates

Run `npm run publish:home` or double-click `scripts\publish-home.bat`.

1. Builds the production bundle locally (`npm run deploy:build`).
2. Zips `.next/standalone` and copies it + `scripts/apply-release.ps1` to `SAKU_REMOTE_SHARE\.incoming\`.
3. Runs `apply-release.ps1` on the server via `ssh`:
   - Extracts the zip into a staging folder.
   - Saves `backups\pre-deploy-*.db` (newest 5 kept). If this fails, nothing changes.
   - Stops the Scheduled Task (`SAKU_TASK_NAME`).
   - Atomically swaps `runtime/` (retaining `.runtime-previous-*` for rollback, never touching `data/` or `.env.saku`).
   - Restarts the Scheduled Task and waits up to 30 seconds for `http://127.0.0.1:<SAKU_PORT>/`.
   - If that fails, restores the previous runtime, restarts, and reports an error. The database is not restored automatically.

To reuse this for another project, copy `scripts/publish-home.ps1`, `scripts/publish-home.bat`, `scripts/apply-release.ps1`, and `.env.publish.example`, and adjust the required-files check and build command.

---

## 4. When Keys or Servers Change

### A. You reinstalled or replaced the server (`REMOTE HOST IDENTIFICATION HAS CHANGED`)
Windows/OpenSSH remembers the old server's fingerprint in `~/.ssh/known_hosts`. Remove the old entry on your PC and reconnect:
```powershell
ssh-keygen -R MIRUKU-HP-SERVER
ssh Personal@MIRUKU-HP-SERVER "echo ok"
```
Type `yes` to trust the new server fingerprint.

### B. You switched to a new PC (new client key)
1. On the new PC, run `ssh-keygen -t ed25519` and copy `~/.ssh/id_ed25519.pub`.
2. On the server (Admin PowerShell), append the new key to `C:\ProgramData\ssh\administrators_authorized_keys` and re-apply permissions:
   ```powershell
   Add-Content -Path "C:\ProgramData\ssh\administrators_authorized_keys" -Value "PASTE_NEW_KEY"
   icacls.exe "C:\ProgramData\ssh\administrators_authorized_keys" /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
   ```
3. *(Optional)* Remove the old PC's line from `administrators_authorized_keys` if you no longer use it.
