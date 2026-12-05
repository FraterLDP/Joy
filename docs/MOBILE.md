# Joy on iPhone and Android

Write, Book, World, Search and More share the Studio desktop editor, wiki, theme and project format. The formatting row appears when the manuscript has focus. Notes opens scene continuity flags, margin notes and quick capture. More holds Versions, Settings, drafting Focus and Switch project. Plot, maps, timelines, bonds, import, export, full continuity, updates and AI stay on the computer.

## Where the writing lives

| Choice                     | Project files                                                      | Device state                                                           |
| -------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Keep on this phone only    | iPhone Documents (Files → On My iPhone → Joy), or Android app data | Full local project                                                     |
| Open from iCloud Drive     | iCloud Drive → Joy → project folder                                | Hydrated files and app-local search database                           |
| Choose a folder on Android | The chosen document provider's existing Joy project folder         | Private working copy, persistent folder permission and mirror metadata |
| Desktop                    | The selected folder containing joy.project.json                    | Existing desktop workspace                                             |

For a first cross-device test, copy a project, open that copy on both devices, and make a distinct edit on each. On Windows, open the project through iCloud for Windows or the desktop side of your Android sync provider. Android requires folder selection, persisted access and rename support. The phone remembers its scene in local storage.

## What happens to edits

The editor checks the Yjs sidecar before saving and on foreground. It applies external edits and serializes Markdown. Android compares file lengths and modification times with its last mirror. A file present on only one side is copied to the other. An external deletion can therefore cause the file to reappear. Provider writes are staged and checked. Replaced data is archived.

On project open, Joy recognizes numbered copies and provider conflict suffixes alongside an existing original. It joins scene sidecars and notes by ID. For other files, choose **Compare** and select the version to keep. Archived copies and displaced originals live under .joy/conflicts/ in dated, unique folders. A failed merge retains its archive. Joy uses the writer's existing provider and has no account or server.

## Install on Android from Windows

Install Node, Rust, Android Studio, the Android SDK, build tools, JDK and NDK. Set JAVA_HOME, ANDROID_HOME and NDK_HOME to the installations. From the repository root, run these commands for an ARM64 phone.

    npm ci
    rustup target add aarch64-linux-android
    npm run tauri android init
    npm run android:dev
    npm run build:android -- --target aarch64 --apk --debug

Connect a phone with USB debugging enabled and authorize the computer. Find the APK under src-tauri/gen/android/app/build/outputs/apk and install it with **adb install -r path-to-file.apk**. A later APK can update the installation when its application ID and signing key match. Keep the build computer's signing key.

## Install on iPhone from a Mac

Install Xcode, Xcode command-line tools, XcodeGen, CocoaPods, Rust, Node and Python 3. Enable iCloud Documents for app.joy.writer and add container iCloud.app.joy.writer to the signing team. The iOS wrapper merges Joy's entitlements into the initialized Xcode target. Local Documents is available when iCloud is unavailable.

    npm ci
    rustup target add aarch64-apple-ios aarch64-apple-ios-sim
    npm run tauri ios init
    npm run ios:dev
    npm run build:ios -- --target aarch64-sim --debug

Choose the signing team and the connected iPhone in Xcode. A free personal team supports short local signing tests with limited capabilities. Use an enrolled Apple Developer team for iCloud provisioning, TestFlight and distribution.

## Verification

Run npm test, npm run lint, npm run cargo:test, npm run build:web:classic, npm run check:classic and npm run e2e. The phone browser tests use Chromium with iPhone 15 and Pixel 7 device presets. Set CHROME_PATH to an installed Chromium executable. Set JOY_SCREENSHOTS=1 to refresh the [phone captures](screenshots/mobile/). The formatting capture shows the Joy controls. The native keyboard requires a device.

Test native selection, keyboard placement, suspension during autosave, simultaneous offline edits, interrupted writes, revoked Android access, iCloud placeholders and a Windows round trip with a disposable manuscript before relying on phone sync.
