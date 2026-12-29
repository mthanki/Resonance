# Privacy Policy — Resonance

**Last updated:** December 30, 2026

Resonance (`com.resonance.musicplayer`) is an offline-first music player for Android.

## Data Collection
- **No accounts, no ads, no analytics, no trackers.**
- Resonance does **not** collect, sell, share, or transmit your personal data, listening history, playlists, library contents, or device identifiers to the developer or any third-party analytics service.
- All library metadata, playlists, play counts, EQ settings, and pinned/hidden preferences are stored **locally on your device** in SQLite.

## Device Permissions
- **Audio / Storage (`READ_MEDIA_AUDIO` / `READ_EXTERNAL_STORAGE`)**: Used strictly to scan and play audio files stored on your device.
- **Foreground Service / Wake Lock (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`)**: Used to keep audio playback running smoothly with the screen off.
- **Notifications (`POST_NOTIFICATIONS`)**: Used to display media playback controls and lock-screen controls.
- **Internet (`INTERNET`)**: Used **only** when you explicitly tap an online lookup feature (below).

## Optional User-Initiated Network Requests
When you choose to search for lyrics, artist bios, or cover art, Resonance sends only the search query text directly from your device to the relevant public service and caches results locally for offline use:
- **LRCLIB** (`lrclib.net`) — lyrics lookup
- **Wikipedia & Wikimedia Commons** (`wikipedia.org`, `commons.wikimedia.org`) — artist info and images
- **Openverse** (`api.openverse.org`) — open image search
- **iTunes Search API** (`itunes.apple.com`) — album cover lookup
- **Google AI Studio** (`generativelanguage.googleapis.com`) — *strictly optional, off by default*, only used if you enter your own API key in the AI Playlist Assistant. Only library metadata (`title`, `artist`, `album`, `genre`, `year`, `duration`, play/skip stats) is sent when you send a prompt; audio files are never uploaded, and your API key stays on your device (excluded from backups).
- **External Browser**: Tapping the Google Images button opens your device's browser directly.

## Open Source
Resonance is open source under the MIT License: https://github.com/mthanki/Resonance

## Contact
For questions or issues, please open an issue at https://github.com/mthanki/Resonance/issues.
