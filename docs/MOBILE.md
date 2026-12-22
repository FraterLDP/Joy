# Joy on a phone

The phone app is the classic edition with five tabs: Write, Book, World, Search and More. It uses the same page, wiki, settings and project files as the computer. Plot, maps, timelines, the library, import and export stay on the computer, and there is no AI.

On an iPhone, projects are in the app's Documents folder. On Android they are in the app's own storage, so deleting the app deletes them. [Google Drive sync](GOOGLE_DRIVE.md) keeps a copy and carries a book between the phone and the computer.

A page is saved 0.7 seconds after the last key, when the tab changes, and when the app leaves the screen.

## A test version for Android

Every change to the phone app is built by the "Phone app" workflow, which also opens it on an Android emulator and an iPhone simulator. The Android file is in the artifact named `joy-android-test`. It is a debug build for testing and not for a store.

## Building it yourself

Android needs Android Studio, its SDK and NDK, and `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME`. With a phone connected and USB debugging on:

    npm ci
    rustup target add aarch64-linux-android
    npm run android:dev

An iPhone needs a Mac with Xcode, and an Apple developer account to install on a real phone:

    npm ci
    rustup target add aarch64-apple-ios aarch64-apple-ios-sim
    npm run tauri ios init
    npm run ios:dev

The Android project is in the repository. The iPhone project is made by `ios init` and is not.

## Tests

`e2e/mobile.spec.ts` runs the phone screens at iPhone and Pixel sizes in Chromium. It cannot test a real keyboard, a real autocorrect, or a phone stopping the app.
