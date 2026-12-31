# Resonance

**Offline-first Android music player** built with **React Native**, **Expo (SDK 58)**, **Material Design 3** (AMOLED Black + Red & White), and a custom native Kotlin audio & scanner module (`modules/resonance-audio`).

[![Download Latest APK](https://img.shields.io/badge/Download-Latest%20APK-DC2626?style=for-the-badge&logo=android&logoColor=white)](https://github.com/mthanki/Resonance/releases/latest)

## How to Install on Android (Easy, No Play Store Needed)
1. **Tap the button above** (or open [**Releases**](https://github.com/mthanki/Resonance/releases/latest)) and tap **`Resonance-latest.apk`** to download it.
2. Open the downloaded file from your **Notifications** or **Downloads** folder.
3. If Android asks *"Allow installing unknown apps?"*, tap **Settings → Allow from this source**, go back, and tap **Install**. Done!

> **Note:** Android shows a standard warning for apps installed outside the Play Store — totally normal. Zero ads, zero tracking, zero paywall, full source code right here.
>
> **Want automatic updates?** Install [Obtainium](https://github.com/ImranR98/Obtainium) and add `https://github.com/mthanki/Resonance`.

Every push to `master` automatically builds and updates [**Releases → latest**](https://github.com/mthanki/Resonance/releases/latest) via GitHub Actions.

## Highlights
- **Offline-first & private**: Uses local Android `MediaStore` + `expo-sqlite` — no accounts, no tracking, no analytics, no proprietary SDKs.
- **Auto-scan across all storage**: Discovers audio files across internal storage and SD cards (MP3, FLAC, M4A/AAC, OGG/Opus, WAV, ALAC), observes new files automatically, skips short clips/ringtones by default, and includes a Storage Access Framework (SAF) folder picker for hidden `.nomedia` folders.
- **Quick Picks**: Swipeable 3×3 home grid with song pinning, hiding, persistence across restarts, and shuffle refresh.
- **Interactive Now Playing**: Expandable mini-player with an always-accessible draggable **Up Next** queue bottom sheet, live drag-and-drop reordering, and swipe-left remove.
- **Sound Enhancement Engine**: Multi-stage Android DSP pipeline powered by `DynamicsProcessing` (API 28+) with automatic fallback on older Android versions:
  - 20-band Pre-EQ (`47 Hz` – `19.7 kHz`)
  - Optional 4-band Multi-Band Compressor (Volume Leveler)
  - 20-band Post-EQ (custom 10-band EQ offsets interpolated smoothly across 20 bands)
  - Protective true-peak Limiter
  - Optional Spatial Virtualizer & Bass Boost
  - Presets: **Headphone Balanced** (default), **Speaker Voicing** (auto-switches on speakers when enabled), **Dynamic / Surround**, **Warm**, **Detailed**, and **Custom EQ**
- **Library Tools & Smart Playlists**: Most Played, Recently Played, Never Played, Favorites, Heavy Rotation, Recently Added, Forgotten Gems, Long Tracks, custom playlists, duplicate finder, Drive / Big Buttons mode, sleep timer, speed & pitch controls, home screen widget, and offline JSON backup/restore.
- **Cover Art & Metadata Editor**: Edit tags, run batch Cover & Tag Cleaner, crop cover/artist art with an interactive pan/pinch-zoom square cropper, and use optional user-initiated lookups cached locally for offline playback:
  - Lyrics: **LRCLIB** (`lrclib.net`)
  - Artist info & images: **Wikipedia**, **Wikimedia Commons**, **Openverse**, and **iTunes Search API**

## Project Structure
- `modules/resonance-audio/` — Local Kotlin Expo Module (`ResonanceAudioEngine`, `MediaStoreScanner`, `ResonancePlaybackService` with Media3 `ExoPlayer` + `MediaSessionService`, `ResonanceWidgetProvider`, and `ResonanceAudioModule`)
- `src/app/` — Expo Router screens (`Home`, `Library`, `Playlists`, `Search`, `Sound FX`, `Artist Info`, `Tag Cleaner`, `Drive Mode`, `Stats`, `Duplicates`, `Settings`)
- `src/components/` — MD3 UI, `ExpandablePlayer`, `QueueItemRow`, `EnhanceSheet`, `EqCurveChart`, `ImageCropperModal`, `OnlineImagePickerModal`, `TrackRow`, `TrackOptionsSheet`, `AlbumArt`
- `src/db/database.ts` — `expo-sqlite` schema, batched MediaStore sync, smart/custom playlists, play history, settings, JSON backup/restore
- `src/store/` — Zustand state (`useLibraryStore`, `usePlayerStore`, `useSettingsStore`, `useUiStore`)
- `fastlane/metadata/` — F-Droid / store listing metadata & icon

## Building & Running on Android
Because Resonance includes custom native Kotlin code (`DynamicsProcessing`, Media3 foreground service, and `MediaStore` scanning), it requires a development or release build (not Expo Go).

### Local build (JDK 17 + Android SDK)
```bash
npm ci
npx expo prebuild --platform android
npx expo run:android
```

### Cloud APK build with Expo EAS
```bash
npx eas-cli@latest build --platform android --profile release-apk
```

## Checks
```bash
npx tsc --noEmit
npx expo config --type public
npx expo-doctor
```

## Distribution
See [FDROID.md](FDROID.md) for F-Droid build metadata and submission steps.

## License
Licensed under the **MIT License** — see [LICENSE](LICENSE).
