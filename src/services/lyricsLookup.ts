export interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  plainLyrics: string;
  syncedLines: SyncedLyricLine[];
  source: 'lrclib' | 'cache' | 'none';
}

const LRC_LINE_RE = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;

export function parseLrc(lrc: string): SyncedLyricLine[] {
  if (!lrc) return [];
  const lines: SyncedLyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const m = raw.trim().match(LRC_LINE_RE);
    if (!m) continue;
    const mins = Number(m[1]);
    const secs = Number(m[2]);
    const fracStr = m[3] ?? '0';
    const ms =
      fracStr.length === 1
        ? Number(fracStr) * 100
        : fracStr.length === 2
        ? Number(fracStr) * 10
        : Number(fracStr.slice(0, 3));
    const text = m[4].trim();
    lines.push({ timeMs: (mins * 60 + secs) * 1000 + ms, text });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Free, open-source, keyless lyrics lookup powered by LRCLIB (https://lrclib.net).
 * Returns both time-synced (.lrc) lines and plain lyrics.
 */
export async function fetchLyricsOnline(
  title: string,
  artist: string,
  album?: string,
  durationMs?: number
): Promise<LyricsResult | null> {
  const cleanTitle = title.replace(/\([^)]*(official|audio|video|lyrics|hd|hq)[^)]*\)/gi, '').trim();
  const cleanArtist = artist === 'Unknown Artist' ? '' : artist.trim();
  if (!cleanTitle) return null;

  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
    });
    if (cleanArtist) params.set('artist_name', cleanArtist);
    if (album && album !== 'Unknown Album') params.set('album_name', album);
    if (durationMs && durationMs > 0) params.set('duration', String(Math.round(durationMs / 1000)));

    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: { 'User-Agent': 'ResonanceOfflineMusicPlayer/1.0' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.syncedLyrics || data?.plainLyrics) {
        return {
          plainLyrics: String(data.plainLyrics ?? ''),
          syncedLines: parseLrc(String(data.syncedLyrics ?? '')),
          source: 'lrclib',
        };
      }
    }

    // Fallback: fuzzy search
    const q = encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim());
    const searchRes = await fetch(`https://lrclib.net/api/search?q=${q}`, {
      headers: { 'User-Agent': 'ResonanceOfflineMusicPlayer/1.0' },
    });
    if (!searchRes.ok) return null;
    const items = await searchRes.json();
    if (!Array.isArray(items) || items.length === 0) return null;
    const best = items.find((x: { syncedLyrics?: string; plainLyrics?: string }) => x?.syncedLyrics || x?.plainLyrics);
    if (!best) return null;
    return {
      plainLyrics: String(best.plainLyrics ?? ''),
      syncedLines: parseLrc(String(best.syncedLyrics ?? '')),
      source: 'lrclib',
    };
  } catch {
    return null;
  }
}
