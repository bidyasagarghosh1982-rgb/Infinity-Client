# Infinity Client / Infinity Launcher

A Minecraft launcher project. This repository holds the Android launcher app and the GitHub automation that builds it.

## Android launcher

The Android app is a Kotlin + Jetpack Compose launcher module in `android/`.

- Package: `com.infinity.launcher`
- Min Android: 8.0 (API 26)
- Target Android: 15 (API 35)
- Home screen: pick Java, Bedrock or Rust edition, pick a version, pick memory, tap Start.

## Build the APK with GitHub Actions

- `.github/workflows/android.yml` builds `app-debug.apk` on every push to `main` that touches `android/`. The APK is uploaded as the `Infinity-Launcher-Android` artifact.
- `.github/workflows/release.yml` runs on `v*` tags. It builds the APK and publishes it to a GitHub Release as `Infinity-Launcher-android.apk`.

To cut a release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The website download link points at:

`https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-android.apk`

## Local build

```bash
cd android
gradle :app:assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

## Discord

Server setup guide: `docs/discord-server-setup.md`
