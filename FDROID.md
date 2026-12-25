# F-Droid Deployment Guide — Resonance

Resonance (`com.resonance.musicplayer`) has **zero** Google Play Services, Firebase, AdMob, Sentry, Crashlytics, or tracking dependencies, and is licensed under MIT (`LICENSE`).

## Already Prepared in This Repo
- [x] `LICENSE` updated with MIT copyright for Resonance (`mthanki`) while preserving Expo attribution.
- [x] Fastlane store metadata created under `fastlane/metadata/android/en-US/`:
  - `title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/1.txt`, `images/icon.png`
- [x] `eas.json` updated with a `release-apk` profile for universal APK builds (for Uptodown, Aptoide, Samsung Galaxy Store, Indus Appstore, GitHub Releases).
- [x] Confirmed no proprietary/tracking SDKs in `package.json`, `app.json`, `modules/resonance-audio/`, or `src/`.

## Remaining Steps to Submit to F-Droid
1. **Make the GitHub repo public**:
   F-Droid builds from source, so `https://github.com/mthanki/Resonance` must be switched from **Private → Public** (Settings → Danger Zone → Change visibility).
2. **Tag the release** (matches `version: "1.0.0"` and `versionCode: 1` in `app.json`):
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. **Add screenshots** (optional but recommended):
   Put 2–4 phone screenshots (PNG) in `fastlane/metadata/android/en-US/images/phoneScreenshots/` (`1.png`, `2.png`, ...).
4. **Submit an MR to `fdroid/fdroiddata`** (or open a request on GitLab) with `metadata/com.resonance.musicplayer.yml`:
   ```yaml
   Categories:
     - Multimedia
   License: MIT
   SourceCode: https://github.com/mthanki/Resonance
   IssueTracker: https://github.com/mthanki/Resonance/issues
   AutoName: Resonance

   RepoType: git
   Repo: https://github.com/mthanki/Resonance.git

   Builds:
     - versionName: 1.0.0
       versionCode: 1
       commit: v1.0.0
       sudo:
         - apt-get update
         - apt-get install -y curl
       output: android/app/build/outputs/apk/release/app-release-unsigned.apk
       srclibs:
         - nodejs@20
       build:
         - npm ci
         - npx expo prebuild --platform android --no-install
         - cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a

   AutoUpdateMode: Version
   UpdateCheckMode: Tags
   CurrentVersion: 1.0.0
   CurrentVersionCode: 1
   ```
   *(Adjust `srclibs`/Node version or prebuild flags per F-Droid reviewer feedback — F-Droid maintainers help tune the YAML during MR review.)*

## Note on `NonFreeNet` / Anti-Features
Optional user-initiated lookups in `src/services/artistLookup.ts` query public endpoints (**iTunes Search API**, **Openverse**, **Wikipedia**, **Wikimedia Commons**) and do not run in the background or track users. Let reviewers know if asked — F-Droid may optionally note `NonFreeNet` only for the iTunes endpoint if strict.
