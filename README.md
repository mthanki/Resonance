# Resonance

**100% offline Android music player** built with **React Native**, **Expo (SDK 58)**, **Material Design 3** (AMOLED Black + Electric Blue), and a custom native Kotlin audio & scanner module (`modules/resonance-audio`).

## Highlights
- **Zero network dependency**: Uses local Android `MediaStore` + `expo-sqlite` — no cloud, no tracking, no internet permissions required.
- **Auto-scan across all storage**: Discovers audio files across internal storage and SD cards (MP3, FLAC, M4A/AAC, OGG/Opus, WAV, ALAC), observes new files automatically, skips short clips/ringtones by default, and includes a Storage Access Framework (SAF) folder picker for hidden `.nomedia` folders.
- **Windows / Dolby-inspired Sound Enhancement**: Recreates the DSP pipeline captured from a **Lenovo 81VW (Realtek ALC257)** running **Dolby Audio DAX3 / DAP v2.51** + **Microsoft Audio Home Theater Effects**:
  - 20-band Pre-EQ (`47 Hz` – `19.7 kHz`) matching the laptop's `band_20_freq` center frequencies
  - 4-band Multi-Band Compressor (Volume Leveler)
  - 20-band Post-EQ (custom 10-band EQ offsets interpolated across 20 bands)
  - Peak Limiter (Regulator / VolMax distortion protection)
  - Optional Surround Virtualizer & Bass Boost
  - Presets: **Headphone Balanced** (default), **Lenovo 81VW Curve** (auto-switches on speakers when enabled), **Dynamic / Surround**, **Warm**, **Detailed**, and **Custom 10-band EQ**
  - Uses Android `DynamicsProcessing` (API 28+) with automatic `Equalizer` + `LoudnessEnhancer` + `BassBoost` + `Virtualizer` fallback on older versions.
- **Auto-Generated Smart Playlists**: Most Played, Recently Played, Never Played, Favorites, Heavy Rotation (last 14 days), Recently Added, Forgotten Gems, and Long Tracks & Mixes — plus full custom playlists and offline JSON backup/restore.
- **Brand & UI**: Metro Station 2007-inspired halftone blue-to-black fade icon & splash screen paired with Material Design 3 components (`react-native-paper`).

## Project Structure
- `modules/resonance-audio/` — Local Kotlin Expo Module (`ResonanceAudioEngine`, `MediaStoreScanner`, `ResonancePlaybackService` with Media3 `ExoPlayer` + `MediaSessionService`, and `ResonanceAudioModule`)
- `src/app/` — Expo Router screens (`Home`, `Library`, `Playlists`, `Search`, `playlist/[id]`, `collection`, `settings`)
- `src/components/` — MD3 UI, `NowPlayingModal`, `MiniPlayer`, `EnhanceSheet`, `EqCurveChart`, `ResonanceLogo`, `AlbumArt`
- `src/db/database.ts` — `expo-sqlite` schema, batched MediaStore sync, smart/custom playlists, play history, JSON backup/restore
- `src/store/` — Zustand state (`useLibraryStore`, `usePlayerStore`, `useSettingsStore`)
- `assets/images/` — Generated halftone Blue & Black icon, adaptive foreground/background/monochrome icons, splash screen, and favicon

## Building & Running on Android
Because Resonance includes custom native Kotlin code (`DynamicsProcessing`, Media3 foreground service, and `MediaStore` scanning), it requires a **Development Build** (not Expo Go).

### Option A: Local build (requires Android Studio + JDK 17 + Android SDK)
```bash
npx expo prebuild --platform android
npx expo run:android
```

### Option B: Cloud APK build with Expo EAS (no Android Studio needed)
```bash
npx eas-cli@latest build --platform android --profile preview
```

## Checks
```bash
npx tsc --noEmit
npx expo config --type public
npx expo-doctor
```
