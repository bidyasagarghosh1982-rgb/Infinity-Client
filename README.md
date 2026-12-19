# Infinity Client / Infinity Launcher

A Minecraft launcher project. This repository holds the release automation for the Infinity Launcher on Android, Linux and macOS.

## Android launcher

The Android app is a real Kotlin + Jetpack Compose launcher module in `android/`.

- Package: `com.infinity.launcher`
- Min Android: 8.0 (API 26)
- Target Android: 15 (API 35)
- UI: `android/app/src/main/java/com/infinity/launcher/ui/HomeScreen.kt`
  - Pick Java, Bedrock or Rust edition
  - Pick a game version (Java)
  - Pick memory size
  - Tap **Start** to open the matching game app on the device

## Desktop: Linux and macOS

`.github/workflows/desktop.yml` packages the Electron desktop app for Linux and macOS and attaches the files to the GitHub Release:

- Linux x86_64: `Infinity-Launcher-linux-x86_64.AppImage`
- macOS Intel: `Infinity-Launcher-macos-x64.dmg`
- macOS Apple chip: `Infinity-Launcher-macos-arm64.dmg`

The macOS builds are not signed. On the first open, allow the app in System Settings.

`desktop.yml` reads the app package from the website (`/downloads/desktop-build.zip`). That package holds the built renderer and main files, the app icon and `adm-zip`. Run it with `workflow_dispatch` and the release tag to attach the files to (default `v1.0.0`).

## iOS

There is no iOS app yet. An iOS app needs a separate Apple project built with Xcode on a Mac. The website shows iOS as in planning.

## Website

- https://infinity-client.freebuff.site
- Android button: `downloads/android-manifest.json`
- Linux and macOS buttons: `downloads/platforms-manifest.json`

All download links point at:

`https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/<file>`

## Build the APK with GitHub Actions

- `.github/workflows/android.yml` builds `app-debug.apk` on every push to `main` that touches `android/`. The APK is uploaded as the `Infinity-Launcher-Android` artifact.
- `.github/workflows/release.yml` runs on `v*` tags. It builds the APK and publishes it to a GitHub Release as `Infinity-Launcher-android.apk`.

Local APK build:

```bash
cd android
gradle :app:assembleDebug
```

## Discord

Discord server setup guide: `docs/discord-server-setup.md`
