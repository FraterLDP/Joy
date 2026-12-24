# Google Drive sync

A writer can keep a project in their own Google Drive and open it on another computer or a phone. It is off until they connect an account in Settings and turn it on for the project. The code is in `src-tauri/src/drive`, and the reasons behind it are in [DECISIONS.md](DECISIONS.md).

A build made without a Google client shows nothing about Drive.

## Setting it up once

This needs a Google account that will own the app's sign-in screen. It is free.

1. In the [Google Cloud console](https://console.cloud.google.com/), make a project named Joy.
2. Under APIs & Services, enable the **Google Drive API** and the **Google Picker API**. The second one is for choosing Library files.
3. On the OAuth consent screen, choose External, fill in the app name and an email address for support, and add the scope `https://www.googleapis.com/auth/drive.file`.
4. Publish the app. While it is in Testing, Google signs everyone out after seven days.
5. Under Credentials, create an OAuth client ID of the type **Desktop app**.
6. In the GitHub repository, under Settings, Secrets and variables, Actions, add the client ID as a **variable** named `JOY_GOOGLE_CLIENT_ID` and the client secret as a **secret** named `JOY_GOOGLE_CLIENT_SECRET`.

The next build has Google Drive in it. For a build on your own computer, set the two as environment variables first.

## Library documents

**Add from Google Drive** in the Library opens Google's own page in the browser. The writer chooses Google Docs, Word, PDF, Markdown, or text files, and Joy copies their text into the Library. Joy can open only the files chosen there. The first time, this also connects the account. The code is in `src/state/libraryDrive.ts` and `drive_pick`, `drive_read`, and `drive_changes` in `src-tauri/src/drive/mod.rs`.

- Joy looks for changes when a project opens, when the writer comes back to it, and on **Check Google Drive now**. A document that changed only in Drive is brought up to date.
- When a document changed in both places, the writer chooses. Their own version is kept as a separate note if they take the one from Drive.
- Nothing is written back to the file in Drive, and a document whose file is deleted there stays in the Library.
- Pictures are not brought in. Google converts documents up to 10 MB; above that, Joy asks for the plain text.

## Encryption

A writer can encrypt a project in Settings, before its first sync or later. Drive then holds a folder named like "Encrypted project 4F2A" with `joy.lock.json` and files whose names and contents cannot be read. The code is in `src-tauri/src/drive/lock.rs`.

- Every other device asks for the passphrase or the recovery code once.
- A device that already opens the book can set a new passphrase, even when the old one is forgotten.
- Without a passphrase, a recovery code, or such a device, nobody can open the copy in Drive. The project folder on the writer's own computer is not affected.
- After a project is encrypted, its readable copy stays in Drive's trash for up to 30 days unless the writer empties it.

## Not proven yet

- The encryption uses well-known ciphers from the RustCrypto project, but nobody outside Joy has reviewed how Joy uses them. Have that done before encrypted sync is sold.

- The tests run the whole sync against a stand-in for Drive. It has not run against Google's own service. The same is true of choosing Library files: that page is described in Google's guide for desktop apps, and Joy has not opened it yet.
- On a phone, the sign-in opens the browser and comes back to an address on the phone itself. An iPhone may pause Joy while the browser is open, and then the sign-in does not finish. A store release should use Google's own sign-in for Android and iPhone.
