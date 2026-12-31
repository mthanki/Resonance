import * as SQLite from 'expo-sqlite';
import type { ScannedTrack } from '../../modules/resonance-audio';
import { DEFAULT_ENHANCEMENT_CONFIG } from '@/constants/enhancementPresets';
import type {
  AppSettings,
  CustomPlaylist,
  SmartPlaylistId,
  SmartPlaylistInfo,
  Track,
} from '@/types/music';
import { Colors } from '@/theme/tokens';

const DB_NAME = 'resonance.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

interface TrackRow {
  id: string;
  media_store_id: string;
  title: string;
  artist: string;
  album: string;
  album_id: string;
  duration_ms: number;
  date_added: number;
  date_modified: number;
  size_bytes: number;
  mime_type: string;
  format: string;
  bitrate_kbps: number;
  track_number: number;
  year: number;
  genre?: string | null;
  album_artist?: string | null;
  composer?: string | null;
  folder_path: string;
  folder_name: string;
  content_uri: string;
  source: 'mediastore' | 'saf';
  artwork_uri: string | null;
  play_count: number;
  skip_count: number;
  total_listen_ms: number;
  last_played_at: number | null;
  first_played_at: number | null;
  is_favorite: number;
}

function mapTrackRow(r: TrackRow): Track {
  return {
    id: r.id,
    mediaStoreId: r.media_store_id,
    title: r.title,
    artist: r.artist,
    album: r.album,
    albumId: r.album_id,
    durationMs: r.duration_ms,
    dateAdded: r.date_added,
    dateModified: r.date_modified,
    sizeBytes: r.size_bytes,
    mimeType: r.mime_type,
    format: r.format,
    bitrateKbps: r.bitrate_kbps,
    trackNumber: r.track_number,
    year: r.year,
    genre: r.genre ?? '',
    albumArtist: r.album_artist ?? '',
    composer: r.composer ?? '',
    folderPath: r.folder_path,
    folderName: r.folder_name,
    contentUri: r.content_uri,
    source: r.source,
    artworkUri: r.artwork_uri,
    playCount: r.play_count,
    skipCount: r.skip_count,
    totalListenMs: r.total_listen_ms,
    lastPlayedAt: r.last_played_at,
    firstPlayedAt: r.first_played_at,
    isFavorite: r.is_favorite === 1,
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  enhancement: DEFAULT_ENHANCEMENT_CONFIG,
  minDurationSeconds: 15,
  excludedFolders: ['ringtones', 'notifications', 'alarms', 'whatsapp audio', 'whatsapp voice notes', 'call_rec'],
  safFolderUris: [],
  pauseOnDisconnect: true,
  showAudioMetadata: false,
  sortKey: 'title',
  sortDesc: false,
  pinnedTileIds: [],
  hiddenTileIds: [],
  aiApiKey: '',
  aiModel: '',
};

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS tracks (
          id TEXT PRIMARY KEY NOT NULL,
          media_store_id TEXT NOT NULL,
          title TEXT NOT NULL,
          artist TEXT NOT NULL,
          album TEXT NOT NULL,
          album_id TEXT NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          date_added INTEGER NOT NULL DEFAULT 0,
          date_modified INTEGER NOT NULL DEFAULT 0,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          mime_type TEXT NOT NULL DEFAULT 'audio/*',
          format TEXT NOT NULL DEFAULT 'AUDIO',
          bitrate_kbps INTEGER NOT NULL DEFAULT 0,
          track_number INTEGER NOT NULL DEFAULT 0,
          year INTEGER NOT NULL DEFAULT 0,
          folder_path TEXT NOT NULL DEFAULT '',
          folder_name TEXT NOT NULL DEFAULT 'Storage',
          content_uri TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'mediastore',
          artwork_uri TEXT,
          play_count INTEGER NOT NULL DEFAULT 0,
          skip_count INTEGER NOT NULL DEFAULT 0,
          total_listen_ms INTEGER NOT NULL DEFAULT 0,
          last_played_at INTEGER,
          first_played_at INTEGER,
          is_favorite INTEGER NOT NULL DEFAULT 0,
          is_missing INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_tracks_title ON tracks(title COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_tracks_play_count ON tracks(play_count DESC);
        CREATE INDEX IF NOT EXISTS idx_tracks_last_played ON tracks(last_played_at DESC);
        CREATE INDEX IF NOT EXISTS idx_tracks_date_added ON tracks(date_added DESC);
        CREATE INDEX IF NOT EXISTS idx_tracks_favorite ON tracks(is_favorite);
        CREATE INDEX IF NOT EXISTS idx_tracks_album ON tracks(album, artist);
        CREATE INDEX IF NOT EXISTS idx_tracks_folder ON tracks(folder_path);

        CREATE TABLE IF NOT EXISTS play_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          track_id TEXT NOT NULL,
          played_at INTEGER NOT NULL,
          listen_ms INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_play_history_played_at ON play_history(played_at DESC);
        CREATE INDEX IF NOT EXISTS idx_play_history_track ON play_history(track_id);

        CREATE TABLE IF NOT EXISTS playlists (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlist_tracks (
          playlist_id TEXT NOT NULL,
          track_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          added_at INTEGER NOT NULL,
          PRIMARY KEY (playlist_id, track_id),
          FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
          FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_tracks_order ON playlist_tracks(playlist_id, position ASC);

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      // Safe migration for user-edited metadata flag
      try {
        await db.execAsync('ALTER TABLE tracks ADD COLUMN is_meta_edited INTEGER NOT NULL DEFAULT 0;');
      } catch {
        // column already exists
      }
      // Safe migrations for richer AI/library metadata
      for (const col of ['genre', 'album_artist', 'composer']) {
        try {
          await db.execAsync(`ALTER TABLE tracks ADD COLUMN ${col} TEXT NOT NULL DEFAULT '';`);
        } catch {
          // column already exists
        }
      }
      // Safe migration for AI placeholder playlist flag
      try {
        await db.execAsync('ALTER TABLE playlists ADD COLUMN is_ai_placeholder INTEGER NOT NULL DEFAULT 0;');
      } catch {
        // column already exists
      }
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS ai_conversations (
          playlist_id TEXT PRIMARY KEY NOT NULL,
          messages_json TEXT NOT NULL DEFAULT '[]',
          history_json TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function syncScannedTracks(
  scanned: ScannedTrack[],
  source: 'mediastore' | 'saf' | 'all' = 'all'
): Promise<void> {
  const db = await getDb();
  const seenIds = new Set(scanned.map((t) => t.id));

  await db.withTransactionAsync(async () => {
    if (source === 'all') {
      await db.runAsync('UPDATE tracks SET is_missing = 1');
    } else {
      await db.runAsync('UPDATE tracks SET is_missing = 1 WHERE source = ?', [source]);
    }

    for (const t of scanned) {
      await db.runAsync(
        `INSERT INTO tracks (
          id, media_store_id, title, artist, album, album_id, duration_ms,
          date_added, date_modified, size_bytes, mime_type, format, bitrate_kbps,
          track_number, year, genre, album_artist, composer, folder_path, folder_name, content_uri, source, is_missing
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(id) DO UPDATE SET
          media_store_id = excluded.media_store_id,
          title = CASE WHEN tracks.is_meta_edited = 1 THEN tracks.title ELSE excluded.title END,
          artist = CASE WHEN tracks.is_meta_edited = 1 THEN tracks.artist ELSE excluded.artist END,
          album = CASE WHEN tracks.is_meta_edited = 1 THEN tracks.album ELSE excluded.album END,
          album_id = excluded.album_id,
          duration_ms = excluded.duration_ms,
          date_added = excluded.date_added,
          date_modified = excluded.date_modified,
          size_bytes = excluded.size_bytes,
          mime_type = excluded.mime_type,
          format = excluded.format,
          bitrate_kbps = excluded.bitrate_kbps,
          track_number = CASE WHEN tracks.is_meta_edited = 1 THEN tracks.track_number ELSE excluded.track_number END,
          year = CASE WHEN tracks.is_meta_edited = 1 THEN tracks.year ELSE excluded.year END,
          genre = CASE WHEN excluded.genre != '' THEN excluded.genre ELSE tracks.genre END,
          album_artist = CASE WHEN excluded.album_artist != '' THEN excluded.album_artist ELSE tracks.album_artist END,
          composer = CASE WHEN excluded.composer != '' THEN excluded.composer ELSE tracks.composer END,
          folder_path = excluded.folder_path,
          folder_name = excluded.folder_name,
          content_uri = excluded.content_uri,
          source = excluded.source,
          is_missing = 0`,
        [
          t.id,
          t.mediaStoreId,
          t.title,
          t.artist,
          t.album,
          t.albumId,
          t.durationMs,
          t.dateAdded,
          t.dateModified,
          t.sizeBytes,
          t.mimeType,
          t.format,
          t.bitrateKbps,
          t.trackNumber,
          t.year,
          t.genre ?? '',
          t.albumArtist ?? '',
          t.composer ?? '',
          t.folderPath,
          t.folderName,
          t.contentUri,
          t.source,
        ]
      );
    }

    // Keep track rows that are missing only if user has stats or playlists referencing them
    if (seenIds.size === 0 && source === 'all') {
      await db.runAsync(
        'DELETE FROM tracks WHERE is_missing = 1 AND play_count = 0 AND is_favorite = 0 AND id NOT IN (SELECT track_id FROM playlist_tracks)'
      );
    }
  });
}

export async function getAllTracks(): Promise<Track[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    'SELECT * FROM tracks WHERE is_missing = 0 ORDER BY title COLLATE NOCASE ASC'
  );
  return rows.map(mapTrackRow);
}

export async function searchTracks(query: string): Promise<Track[]> {
  const db = await getDb();
  const pattern = `%${query.trim()}%`;
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT * FROM tracks
     WHERE is_missing = 0 AND (
       title LIKE ? OR artist LIKE ? OR album LIKE ? OR folder_name LIKE ?
     )
     ORDER BY play_count DESC, title COLLATE NOCASE ASC
     LIMIT 200`,
    [pattern, pattern, pattern, pattern]
  );
  return rows.map(mapTrackRow);
}

export async function updateTrackArtworkUri(trackId: string, artworkUri: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE tracks SET artwork_uri = ? WHERE id = ?', [artworkUri, trackId]);
}

export async function updateTrackMetadata(
  trackId: string,
  meta: {
    title: string;
    artist: string;
    album: string;
    year: number;
    trackNumber: number;
    artworkUri?: string | null;
  }
): Promise<void> {
  const db = await getDb();
  if (meta.artworkUri !== undefined) {
    await db.runAsync(
      `UPDATE tracks
       SET title = ?, artist = ?, album = ?, year = ?, track_number = ?, artwork_uri = ?, is_meta_edited = 1
       WHERE id = ?`,
      [meta.title, meta.artist, meta.album, meta.year, meta.trackNumber, meta.artworkUri, trackId]
    );
  } else {
    await db.runAsync(
      `UPDATE tracks
       SET title = ?, artist = ?, album = ?, year = ?, track_number = ?, is_meta_edited = 1
       WHERE id = ?`,
      [meta.title, meta.artist, meta.album, meta.year, meta.trackNumber, trackId]
    );
  }
}

export async function recordTrackPlay(trackId: string, listenMs: number): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE tracks
       SET play_count = play_count + 1,
           total_listen_ms = total_listen_ms + ?,
           last_played_at = ?,
           first_played_at = COALESCE(first_played_at, ?)
       WHERE id = ?`,
      [Math.max(0, Math.round(listenMs)), now, now, trackId]
    );
    await db.runAsync(
      'INSERT INTO play_history (track_id, played_at, listen_ms) VALUES (?, ?, ?)',
      [trackId, now, Math.max(0, Math.round(listenMs))]
    );
  });
}

export async function recordTrackSkip(trackId: string, listenMs: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE tracks SET skip_count = skip_count + 1, total_listen_ms = total_listen_ms + ? WHERE id = ?',
    [Math.max(0, Math.round(listenMs)), trackId]
  );
}

export async function toggleTrackFavorite(trackId: string, favorite: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE tracks SET is_favorite = ? WHERE id = ?', [favorite ? 1 : 0, trackId]);
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getSmartPlaylistSummaries(): Promise<SmartPlaylistInfo[]> {
  const db = await getDb();
  const now = Date.now();
  const twoWeeksAgo = now - 14 * DAY_MS;
  const thirtyDaysAgo = now - 30 * DAY_MS;

  const [
    mostPlayed,
    recentlyPlayed,
    neverPlayed,
    recentlyAdded,
    favorites,
    heavyRotation,
    forgottenFavs,
    longTracks,
  ] = await Promise.all([
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND play_count > 0'),
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND last_played_at IS NOT NULL'),
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND play_count = 0'),
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0'),
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND is_favorite = 1'),
    db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(DISTINCT ph.track_id) as c FROM play_history ph
       JOIN tracks t ON t.id = ph.track_id
       WHERE t.is_missing = 0 AND ph.played_at >= ?`,
      [twoWeeksAgo]
    ),
    db.getFirstAsync<{ c: number }>(
      'SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND play_count >= 3 AND (last_played_at IS NULL OR last_played_at < ?)',
      [thirtyDaysAgo]
    ),
    db.getFirstAsync<{ c: number }>(
      'SELECT COUNT(*) as c FROM tracks WHERE is_missing = 0 AND duration_ms >= 480000'
    ),
  ]);

  return [
    {
      id: 'smart_most_played',
      title: 'Most Played',
      subtitle: 'Your all-time top tracks',
      icon: 'fire',
      accent: '#FB7185', // Coral Rose
      trackCount: mostPlayed?.c ?? 0,
    },
    {
      id: 'smart_recently_played',
      title: 'Recently Played',
      subtitle: 'Pick up where you left off',
      icon: 'history',
      accent: '#38BDF8', // Sky Cyan
      trackCount: Math.min(recentlyPlayed?.c ?? 0, 100),
    },
    {
      id: 'smart_never_played',
      title: 'Never Played',
      subtitle: 'Hidden gems waiting for you',
      icon: 'compass-outline',
      accent: '#34D399', // Mint Emerald
      trackCount: neverPlayed?.c ?? 0,
    },
    {
      id: 'smart_favorites',
      title: 'Favorites',
      subtitle: 'Tracks you hearted',
      icon: 'heart',
      accent: '#F472B6', // Soft Pink
      trackCount: favorites?.c ?? 0,
    },
    {
      id: 'smart_heavy_rotation',
      title: 'Heavy Rotation',
      subtitle: 'Top repeats (last 14 days)',
      icon: 'repeat',
      accent: '#FBBF24', // Warm Amber
      trackCount: heavyRotation?.c ?? 0,
    },
    {
      id: 'smart_recently_added',
      title: 'Recently Added',
      subtitle: 'Latest music on storage',
      icon: 'clock-plus-outline',
      accent: '#60A5FA', // Clear Blue
      trackCount: Math.min(recentlyAdded?.c ?? 0, 100),
    },
    {
      id: 'smart_forgotten_favorites',
      title: 'Forgotten Gems',
      subtitle: 'Loved before, missed 30+ days',
      icon: 'star-outline',
      accent: '#C084FC', // Soft Lavender
      trackCount: forgottenFavs?.c ?? 0,
    },
    {
      id: 'smart_long_tracks',
      title: 'Long Tracks & Mixes',
      subtitle: 'Songs 8 minutes or longer',
      icon: 'timer-music-outline',
      accent: '#2DD4BF', // Teal
      trackCount: longTracks?.c ?? 0,
    },
  ];
}

export async function getSmartPlaylistTracks(id: SmartPlaylistId): Promise<Track[]> {
  const db = await getDb();
  const now = Date.now();
  let rows: TrackRow[] = [];

  switch (id) {
    case 'smart_most_played':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 AND play_count > 0 ORDER BY play_count DESC, last_played_at DESC LIMIT 150'
      );
      break;
    case 'smart_recently_played':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 AND last_played_at IS NOT NULL ORDER BY last_played_at DESC LIMIT 100'
      );
      break;
    case 'smart_never_played':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 AND play_count = 0 ORDER BY date_added DESC'
      );
      break;
    case 'smart_recently_added':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 ORDER BY date_added DESC LIMIT 100'
      );
      break;
    case 'smart_favorites':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 AND is_favorite = 1 ORDER BY title COLLATE NOCASE ASC'
      );
      break;
    case 'smart_heavy_rotation':
      rows = await db.getAllAsync<TrackRow>(
        `SELECT t.* FROM tracks t
         JOIN (
           SELECT track_id, COUNT(*) AS recent_plays, MAX(played_at) AS last_p
           FROM play_history
           WHERE played_at >= ?
           GROUP BY track_id
         ) ph ON ph.track_id = t.id
         WHERE t.is_missing = 0
         ORDER BY ph.recent_plays DESC, ph.last_p DESC
         LIMIT 100`,
        [now - 14 * DAY_MS]
      );
      break;
    case 'smart_forgotten_favorites':
      rows = await db.getAllAsync<TrackRow>(
        `SELECT * FROM tracks
         WHERE is_missing = 0 AND play_count >= 3
           AND (last_played_at IS NULL OR last_played_at < ?)
         ORDER BY play_count DESC, last_played_at ASC
         LIMIT 100`,
        [now - 30 * DAY_MS]
      );
      break;
    case 'smart_long_tracks':
      rows = await db.getAllAsync<TrackRow>(
        'SELECT * FROM tracks WHERE is_missing = 0 AND duration_ms >= 480000 ORDER BY duration_ms DESC'
      );
      break;
  }

  return rows.map(mapTrackRow);
}

// ---------- Custom Playlists ----------

interface PlaylistRow {
  id: string;
  name: string;
  description: string;
  created_at: number;
  updated_at: number;
  track_count: number;
  total_duration_ms: number;
  is_ai_placeholder?: number;
  has_ai_conversation?: number;
}

export async function getCustomPlaylists(): Promise<CustomPlaylist[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PlaylistRow>(
    `SELECT p.*,
            COUNT(t.id) AS track_count,
            COALESCE(SUM(t.duration_ms), 0) AS total_duration_ms,
            EXISTS(SELECT 1 FROM ai_conversations ac WHERE ac.playlist_id = p.id) AS has_ai_conversation
     FROM playlists p
     LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
     LEFT JOIN tracks t ON t.id = pt.track_id AND t.is_missing = 0
     GROUP BY p.id
     ORDER BY p.updated_at DESC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    trackCount: r.track_count,
    totalDurationMs: r.total_duration_ms,
    isAiPlaceholder: (r.is_ai_placeholder ?? 0) === 1,
    hasAiConversation: (r.has_ai_conversation ?? 0) === 1,
  }));
}

export async function createCustomPlaylist(
  name: string,
  description = '',
  options?: { isAiPlaceholder?: boolean }
): Promise<CustomPlaylist> {
  const db = await getDb();
  const now = Date.now();
  const id = `pl_${now}_${Math.floor(Math.random() * 10000)}`;
  const isPlaceholder = options?.isAiPlaceholder === true;
  await db.runAsync(
    'INSERT INTO playlists (id, name, description, created_at, updated_at, is_ai_placeholder) VALUES (?, ?, ?, ?, ?, ?)',
    [id, name.trim(), description.trim(), now, now, isPlaceholder ? 1 : 0]
  );
  return {
    id,
    name: name.trim(),
    description: description.trim(),
    createdAt: now,
    updatedAt: now,
    trackCount: 0,
    totalDurationMs: 0,
    isAiPlaceholder: isPlaceholder,
    hasAiConversation: false,
  };
}

export async function renameCustomPlaylist(
  id: string,
  name: string,
  description = '',
  options?: { isAiPlaceholder?: boolean }
): Promise<void> {
  const db = await getDb();
  const isPlaceholder = options?.isAiPlaceholder === true ? 1 : 0;
  await db.runAsync(
    'UPDATE playlists SET name = ?, description = ?, updated_at = ?, is_ai_placeholder = ? WHERE id = ?',
    [name.trim(), description.trim(), Date.now(), isPlaceholder, id]
  );
}

export async function deleteCustomPlaylist(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM playlists WHERE id = ?', [id]);
}

export async function addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
  await addTracksToPlaylist(playlistId, [trackId]);
}

export async function addTracksToPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const db = await getDb();
  const uniqueIds = Array.from(new Set(trackIds));
  const maxPos = await db.getFirstAsync<{ mp: number | null }>(
    'SELECT MAX(position) as mp FROM playlist_tracks WHERE playlist_id = ?',
    [playlistId]
  );
  let nextPos = (maxPos?.mp ?? -1) + 1;
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const trackId of uniqueIds) {
      await db.runAsync(
        'INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)',
        [playlistId, trackId, nextPos++, now]
      );
    }
    await db.runAsync(
      'UPDATE playlists SET updated_at = ?, is_ai_placeholder = 0 WHERE id = ?',
      [now, playlistId]
    );
  });
}

// ---------- AI Conversations (linked to playlists) ----------

export async function createAiConversation(playlistId: string): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.runAsync(
    'INSERT OR IGNORE INTO ai_conversations (playlist_id, messages_json, history_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    [playlistId, '[]', '[]', now, now]
  );
}

export async function getAiConversation(playlistId: string): Promise<{
  messagesJson: string;
  historyJson: string;
  updatedAt: number;
} | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    messages_json: string;
    history_json: string;
    updated_at: number;
  }>(
    'SELECT messages_json, history_json, updated_at FROM ai_conversations WHERE playlist_id = ?',
    [playlistId]
  );
  if (!row) return null;
  return {
    messagesJson: row.messages_json,
    historyJson: row.history_json,
    updatedAt: row.updated_at,
  };
}

export async function saveAiConversation(
  playlistId: string,
  messagesJson: string,
  historyJson: string
): Promise<boolean> {
  const db = await getDb();
  const exists = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM playlists WHERE id = ?',
    [playlistId]
  );
  if (!exists) return false;
  const now = Date.now();
  try {
    await db.runAsync(
      `INSERT INTO ai_conversations (playlist_id, messages_json, history_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(playlist_id) DO UPDATE SET
         messages_json = excluded.messages_json,
         history_json = excluded.history_json,
         updated_at = excluded.updated_at`,
      [playlistId, messagesJson, historyJson, now, now]
    );
    return true;
  } catch {
    return false;
  }
}

export async function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?', [
    playlistId,
    trackId,
  ]);
  await db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', [Date.now(), playlistId]);
}

export async function deleteTracksFromDb(trackIds: string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const id of trackIds) {
      await db.runAsync('DELETE FROM playlist_tracks WHERE track_id = ?', [id]);
      await db.runAsync('DELETE FROM play_history WHERE track_id = ?', [id]);
      await db.runAsync('DELETE FROM tracks WHERE id = ?', [id]);
    }
  });
}

export async function getCustomPlaylistTracks(playlistId: string): Promise<Track[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.* FROM playlist_tracks pt
     JOIN tracks t ON t.id = pt.track_id
     WHERE pt.playlist_id = ? AND t.is_missing = 0
     ORDER BY pt.position ASC`,
    [playlistId]
  );
  return rows.map(mapTrackRow);
}

// ---------- Settings ----------

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    enhancement: { ...DEFAULT_ENHANCEMENT_CONFIG, customBands10: [...DEFAULT_ENHANCEMENT_CONFIG.customBands10] },
    excludedFolders: [...DEFAULT_SETTINGS.excludedFolders],
    safFolderUris: [...DEFAULT_SETTINGS.safFolderUris],
  };

  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.value);
      if (r.key === 'enhancement' && parsed && typeof parsed === 'object') {
        merged.enhancement = { ...merged.enhancement, ...parsed };
        const validPresets = new Set([
          'headphone_balanced',
          'speaker_curve',
          'dynamic_surround',
          'warm',
          'detailed',
          'custom',
        ]);
        if (!validPresets.has(merged.enhancement.preset)) {
          merged.enhancement.preset = 'speaker_curve';
        }
      } else if (r.key === 'minDurationSeconds' && typeof parsed === 'number') {
        merged.minDurationSeconds = parsed;
      } else if (r.key === 'excludedFolders' && Array.isArray(parsed)) {
        merged.excludedFolders = parsed;
      } else if (r.key === 'safFolderUris' && Array.isArray(parsed)) {
        merged.safFolderUris = parsed;
      } else if (r.key === 'pauseOnDisconnect' && typeof parsed === 'boolean') {
        merged.pauseOnDisconnect = parsed;
      } else if (r.key === 'showAudioMetadata' && typeof parsed === 'boolean') {
        merged.showAudioMetadata = parsed;
      } else if (r.key === 'sortKey' && typeof parsed === 'string') {
        merged.sortKey = parsed as AppSettings['sortKey'];
      } else if (r.key === 'sortDesc' && typeof parsed === 'boolean') {
        merged.sortDesc = parsed;
      } else if (r.key === 'pinnedTileIds' && Array.isArray(parsed)) {
        merged.pinnedTileIds = parsed.filter((x): x is string => typeof x === 'string');
      } else if (r.key === 'hiddenTileIds' && Array.isArray(parsed)) {
        merged.hiddenTileIds = parsed.filter((x): x is string => typeof x === 'string');
      } else if (r.key === 'aiApiKey' && typeof parsed === 'string') {
        merged.aiApiKey = parsed;
      } else if (r.key === 'aiModel' && typeof parsed === 'string') {
        merged.aiModel = parsed;
      }
    } catch {
      // ignore corrupted entry
    }
  }
  return merged;
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, JSON.stringify(value)]
  );
}

// ---------- Artist Images (offline-cached custom artist portraits) ----------

async function ensureArtistImagesTable(): Promise<SQLite.SQLiteDatabase> {
  const db = await getDb();
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS artist_images (
      artist_key TEXT PRIMARY KEY NOT NULL,
      image_uri TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  return db;
}

export async function getAllArtistImages(): Promise<Record<string, string>> {
  const db = await ensureArtistImagesTable();
  const rows = await db.getAllAsync<{ artist_key: string; image_uri: string }>(
    'SELECT artist_key, image_uri FROM artist_images'
  );
  const map: Record<string, string> = {};
  for (const r of rows) map[r.artist_key] = r.image_uri;
  return map;
}

export async function saveArtistImage(artistName: string, imageUri: string): Promise<void> {
  const db = await ensureArtistImagesTable();
  await db.runAsync(
    'INSERT INTO artist_images (artist_key, image_uri, updated_at) VALUES (?, ?, ?) ON CONFLICT(artist_key) DO UPDATE SET image_uri = excluded.image_uri, updated_at = excluded.updated_at',
    [artistName.trim().toLowerCase(), imageUri, Date.now()]
  );
}

export async function deleteArtistImage(artistName: string): Promise<void> {
  const db = await ensureArtistImagesTable();
  await db.runAsync('DELETE FROM artist_images WHERE artist_key = ?', [
    artistName.trim().toLowerCase(),
  ]);
}

// ---------- Offline Lyrics Cache ----------

async function ensureLyricsCacheTable(): Promise<SQLite.SQLiteDatabase> {
  const db = await getDb();
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS lyrics_cache (
      track_id TEXT PRIMARY KEY NOT NULL,
      plain_lyrics TEXT NOT NULL DEFAULT '',
      synced_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  return db;
}

export async function getCachedLyrics(trackId: string): Promise<{
  plainLyrics: string;
  syncedJson: string;
} | null> {
  const db = await ensureLyricsCacheTable();
  const row = await db.getFirstAsync<{ plain_lyrics: string; synced_json: string }>(
    'SELECT plain_lyrics, synced_json FROM lyrics_cache WHERE track_id = ?',
    [trackId]
  );
  if (!row) return null;
  return { plainLyrics: row.plain_lyrics, syncedJson: row.synced_json };
}

export async function saveCachedLyrics(
  trackId: string,
  plainLyrics: string,
  syncedJson: string
): Promise<void> {
  const db = await ensureLyricsCacheTable();
  await db.runAsync(
    'INSERT INTO lyrics_cache (track_id, plain_lyrics, synced_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(track_id) DO UPDATE SET plain_lyrics = excluded.plain_lyrics, synced_json = excluded.synced_json, updated_at = excluded.updated_at',
    [trackId, plainLyrics, syncedJson, Date.now()]
  );
}

// ---------- Backup & Restore ----------

export interface ResonanceBackupPayload {
  version: 1;
  exportedAt: number;
  stats: Array<{
    id: string;
    playCount: number;
    skipCount: number;
    totalListenMs: number;
    lastPlayedAt: number | null;
    firstPlayedAt: number | null;
    isFavorite: boolean;
  }>;
  playlists: Array<{
    id: string;
    name: string;
    description: string;
    createdAt: number;
    updatedAt: number;
    trackIds: string[];
  }>;
  settings: AppSettings;
}

export async function exportBackupData(): Promise<ResonanceBackupPayload> {
  const db = await getDb();
  const statsRows = await db.getAllAsync<{
    id: string;
    play_count: number;
    skip_count: number;
    total_listen_ms: number;
    last_played_at: number | null;
    first_played_at: number | null;
    is_favorite: number;
  }>(
    'SELECT id, play_count, skip_count, total_listen_ms, last_played_at, first_played_at, is_favorite FROM tracks WHERE play_count > 0 OR is_favorite = 1 OR skip_count > 0'
  );
  const plRows = await db.getAllAsync<{ id: string; name: string; description: string; created_at: number; updated_at: number }>(
    'SELECT * FROM playlists'
  );
  const playlists: ResonanceBackupPayload['playlists'] = [];
  for (const p of plRows) {
    const ptRows = await db.getAllAsync<{ track_id: string }>(
      'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
      [p.id]
    );
    playlists.push({
      id: p.id,
      name: p.name,
      description: p.description,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      trackIds: ptRows.map((x) => x.track_id),
    });
  }
  const settings = await loadSettings();
  // Never export user API keys in backup files
  const safeSettings: AppSettings = { ...settings, aiApiKey: '' };
  return {
    version: 1,
    exportedAt: Date.now(),
    stats: statsRows.map((r) => ({
      id: r.id,
      playCount: r.play_count,
      skipCount: r.skip_count,
      totalListenMs: r.total_listen_ms,
      lastPlayedAt: r.last_played_at,
      firstPlayedAt: r.first_played_at,
      isFavorite: r.is_favorite === 1,
    })),
    playlists,
    settings: safeSettings,
  };
}

// ---------- Play History Time-of-Day Queries (for AI Assistant / future MCP) ----------

export async function getTracksPlayedInTimeWindow(
  startHour: number,
  endHour: number,
  days = 0,
  limit = 40
): Promise<Array<{ trackId: string; windowPlays: number; lastPlayedAt: number; totalListenMs: number }>> {
  const db = await getDb();
  const minTs = days > 0 ? Date.now() - days * DAY_MS : 0;
  const rows = await db.getAllAsync<{ track_id: string; played_at: number; listen_ms: number }>(
    `SELECT ph.track_id, ph.played_at, ph.listen_ms
     FROM play_history ph
     JOIN tracks t ON t.id = ph.track_id
     WHERE t.is_missing = 0 AND ph.played_at >= ?
     ORDER BY ph.played_at DESC`,
    [minTs]
  );
  const buckets = new Map<string, { trackId: string; windowPlays: number; lastPlayedAt: number; totalListenMs: number }>();
  for (const r of rows) {
    const h = new Date(r.played_at).getHours();
    const inWindow =
      startHour <= endHour
        ? h >= startHour && h < endHour
        : h >= startHour || h < endHour; // wraps past midnight (e.g., 22 -> 5)
    if (!inWindow) continue;
    const prev = buckets.get(r.track_id);
    if (prev) {
      prev.windowPlays++;
      prev.totalListenMs += r.listen_ms;
      if (r.played_at > prev.lastPlayedAt) prev.lastPlayedAt = r.played_at;
    } else {
      buckets.set(r.track_id, {
        trackId: r.track_id,
        windowPlays: 1,
        lastPlayedAt: r.played_at,
        totalListenMs: r.listen_ms,
      });
    }
  }
  return Array.from(buckets.values())
    .sort((a, b) => b.windowPlays - a.windowPlays || b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, Math.max(1, Math.min(80, limit)));
}

export async function importBackupData(payload: ResonanceBackupPayload): Promise<{ restoredStats: number; restoredPlaylists: number }> {
  const db = await getDb();
  let restoredStats = 0;
  let restoredPlaylists = 0;

  await db.withTransactionAsync(async () => {
    for (const s of payload.stats ?? []) {
      const res = await db.runAsync(
        `UPDATE tracks
         SET play_count = MAX(play_count, ?),
             skip_count = MAX(skip_count, ?),
             total_listen_ms = MAX(total_listen_ms, ?),
             last_played_at = COALESCE(?, last_played_at),
             first_played_at = COALESCE(first_played_at, ?),
             is_favorite = CASE WHEN ? = 1 THEN 1 ELSE is_favorite END
         WHERE id = ?`,
        [s.playCount, s.skipCount, s.totalListenMs, s.lastPlayedAt, s.firstPlayedAt, s.isFavorite ? 1 : 0, s.id]
      );
      if (res.changes > 0) restoredStats++;
    }

    for (const p of payload.playlists ?? []) {
      await db.runAsync(
        `INSERT INTO playlists (id, name, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, updated_at = excluded.updated_at`,
        [p.id, p.name, p.description, p.createdAt, p.updatedAt]
      );
      let pos = 0;
      for (const tid of p.trackIds ?? []) {
        const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM tracks WHERE id = ?', [tid]);
        if (exists) {
          await db.runAsync(
            'INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)',
            [p.id, tid, pos++, Date.now()]
          );
        }
      }
      restoredPlaylists++;
    }
  });

  if (payload.settings) {
    const keys: Array<keyof AppSettings> = [
      'enhancement',
      'minDurationSeconds',
      'excludedFolders',
      'safFolderUris',
      'pauseOnDisconnect',
      'showAudioMetadata',
      'sortKey',
      'sortDesc',
      'pinnedTileIds',
      'hiddenTileIds',
    ];
    for (const k of keys) {
      if (payload.settings[k] !== undefined) {
        await saveSetting(k, payload.settings[k]);
      }
    }
  }

  return { restoredStats, restoredPlaylists };
}
