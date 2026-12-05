# Windows release setup

The Windows Actions workflow builds x64 setup executables for Classic and Pioneer. A push builds preview installers. Sign in to GitHub, open the successful run, download the artifact for your edition, and extract the setup executable. Install a newer preview over the same edition for a manual update.

## Enable signed in-app updates

Generate the long-lived updater key on the repository owner's Windows PC after installing the repo's Node dependencies. Run these commands from the repo in PowerShell. Keep the private file and its password backed up securely and out of the repo. Use the same key for future releases so installed copies continue to trust updates.

```powershell
$key = Join-Path $env:USERPROFILE ".joy-release\joy-updater.key"
New-Item -ItemType Directory -Force (Split-Path $key) | Out-Null
npm.cmd run tauri -- signer generate --write-keys $key
```

In GitHub's **Settings → Secrets and variables → Actions**, add these three entries. Use the contents of the files, including the full public key string.

| GitHub entry                                | Value                                   |
| ------------------------------------------- | --------------------------------------- |
| Variable `JOY_UPDATER_PUBLIC_KEY`           | Contents of `joy-updater.key.pub`       |
| Secret `TAURI_SIGNING_PRIVATE_KEY`          | Contents of `joy-updater.key`           |
| Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Password chosen when generating the key |

## Publish a version

1. Set the same version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, and the Joy package in `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`. Use a higher numeric version for each release.
2. Put the release commit on `main`. In **Actions → Windows installers → Run workflow**, select `main` and enable **Publish a signed Windows release from main**. This publishes publicly to GitHub after both editions pass.
3. Check the release for both setup executables, the checksum list, and both update manifests. The app reads the manifest for its own edition.
4. Install the first signed release from GitHub to enroll that installation in in-app updates. With an older signed release installed, create a sample project, type a sentence, and wait for the save. Publish a newer release, check for updates, download it, and select **Install and restart**. Reopen the project and check the sentence and installed version.

The updater key authenticates the download to Joy. Windows publisher signing is separate, and these installers do not have a Windows signing certificate.
