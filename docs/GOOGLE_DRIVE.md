# Google Drive sync

A writer can keep a project in their own Google Drive and open it on another computer or a phone. It is off until they connect an account in Settings and turn it on for the project. The code is in `src-tauri/src/drive`, and the reasons behind it are in [DECISIONS.md](DECISIONS.md).

A build made without a Google client shows nothing about Drive.

## Setting it up once

This needs a Google account that will own the app's sign-in screen. It is free.

1. In the [Google Cloud console](https://console.cloud.google.com/), make a project named Joy.
2. Under APIs & Services, enable the **Google Drive API**.
3. On the OAuth consent screen, choose External, fill in the app name and an email address for support, and add the scope `https://www.googleapis.com/auth/drive.file`.
4. Publish the app. While it is in Testing, Google signs everyone out after seven days.
5. Under Credentials, create an OAuth client ID of the type **Desktop app**.
6. In the GitHub repository, under Settings, Secrets and variables, Actions, add the client ID as a **variable** named `JOY_GOOGLE_CLIENT_ID` and the client secret as a **secret** named `JOY_GOOGLE_CLIENT_SECRET`.

The next build has Google Drive in it. For a build on your own computer, set the two as environment variables first.

## Not proven yet

- The tests run the whole sync against a stand-in for Drive. It has not run against Google's own service.
- On a phone, the sign-in opens the browser and comes back to an address on the phone itself. An iPhone may pause Joy while the browser is open, and then the sign-in does not finish. A store release should use Google's own sign-in for Android and iPhone.
