import {
  getCustomPlaylistTracks,
  getSmartPlaylistTracks,
  getTracksPlayedInTimeWindow,
} from '@/db/database';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { AiActionBadge, SmartPlaylistId, Track } from '@/types/music';

export type { AiActionBadge };

export interface AiToolContext {
  placeholderPlaylistId?: string;
  onPlaceholderPromoted?: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AiToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const AI_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: 'get_library_summary',
    description:
      'Get high-level library overview: total tracks, artists, albums, formats, genres, favorites count, total hours listened, and hours/day.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'query_tracks',
    description:
      'Search and filter local music library tracks by text, artist, album, genre, format, favorites, play history, duration, or year. Always use this to find real track IDs before creating or editing playlists.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Case-insensitive text match against title, artist, album, genre, or folder.' },
        artist: { type: 'STRING', description: 'Filter by artist name substring.' },
        album: { type: 'STRING', description: 'Filter by album name substring.' },
        genre: { type: 'STRING', description: 'Filter by genre substring.' },
        format: { type: 'STRING', description: 'Audio format like FLAC, MP3, M4A, OPUS, WAV.' },
        favoriteOnly: { type: 'BOOLEAN' },
        neverPlayedOnly: { type: 'BOOLEAN' },
        minPlayCount: { type: 'INTEGER' },
        notPlayedSinceDays: { type: 'INTEGER', description: 'Include tracks never played or last played more than N days ago.' },
        playedWithinDays: { type: 'INTEGER', description: 'Include tracks played within the last N days.' },
        minDurationSec: { type: 'INTEGER' },
        maxDurationSec: { type: 'INTEGER' },
        minYear: { type: 'INTEGER' },
        maxYear: { type: 'INTEGER' },
        sortBy: {
          type: 'STRING',
          enum: ['playCount', 'skipCount', 'recent', 'oldest', 'duration', 'dateAdded', 'random', 'title'],
        },
        sortDesc: { type: 'BOOLEAN' },
        limit: { type: 'INTEGER', description: 'Max tracks to return (default 40, max 80).' },
      },
    },
  },
  {
    name: 'get_listening_by_time',
    description:
      'Find tracks actually played during a specific time of day using play_history timestamps.',
    parameters: {
      type: 'OBJECT',
      properties: {
        period: {
          type: 'STRING',
          enum: ['late_night', 'morning', 'afternoon', 'evening'],
          description: 'late_night=22:00-05:00, morning=05:00-12:00, afternoon=12:00-17:00, evening=17:00-22:00',
        },
        days: { type: 'INTEGER', description: 'Look back N days (0 or omitted = all time).' },
        limit: { type: 'INTEGER', description: 'Max tracks (default 25, max 60).' },
      },
      required: ['period'],
    },
  },
  {
    name: 'get_listening_stats',
    description:
      'Get listening stats: top artists, top tracks, most-skipped tracks, total plays, total hours, hours/day, and format breakdown.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'list_playlists',
    description: 'List all custom and smart playlists with their IDs, names, descriptions, and track counts.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_playlist_tracks',
    description: 'Get the tracks currently inside a custom or smart playlist by playlistId.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playlistId: { type: 'STRING' },
        limit: { type: 'INTEGER', description: 'Max tracks (default 60, max 120).' },
      },
      required: ['playlistId'],
    },
  },
  {
    name: 'create_playlist',
    description:
      'Create a new custom playlist in SQLite using validated real track IDs from query_tracks or get_listening_by_time.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        description: { type: 'STRING' },
        trackIds: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['name', 'trackIds'],
    },
  },
  {
    name: 'add_tracks_to_playlist',
    description: 'Append one or more tracks to an existing custom playlist.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playlistId: { type: 'STRING' },
        trackIds: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['playlistId', 'trackIds'],
    },
  },
  {
    name: 'remove_tracks_from_playlist',
    description: 'Remove one or more tracks from an existing custom playlist.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playlistId: { type: 'STRING' },
        trackIds: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['playlistId', 'trackIds'],
    },
  },
  {
    name: 'rename_playlist',
    description: 'Rename or update description of an existing custom playlist.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playlistId: { type: 'STRING' },
        name: { type: 'STRING' },
        description: { type: 'STRING' },
      },
      required: ['playlistId', 'name'],
    },
  },
  {
    name: 'delete_playlist',
    description: 'Delete a custom playlist by playlistId (only when the user explicitly asks).',
    parameters: {
      type: 'OBJECT',
      properties: { playlistId: { type: 'STRING' } },
      required: ['playlistId'],
    },
  },
  {
    name: 'play_playlist_or_tracks',
    description: 'Immediately start playback of a playlist or list of tracks in Resonance.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playlistId: { type: 'STRING' },
        trackIds: { type: 'ARRAY', items: { type: 'STRING' } },
        shuffle: { type: 'BOOLEAN' },
      },
    },
  },
  {
    name: 'toggle_favorite',
    description: 'Mark or unmark a track as favorite.',
    parameters: {
      type: 'OBJECT',
      properties: {
        trackId: { type: 'STRING' },
        favorite: { type: 'BOOLEAN' },
      },
      required: ['trackId', 'favorite'],
    },
  },
];

function compactTrack(t: Track) {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    genre: t.genre || undefined,
    year: t.year > 0 ? t.year : undefined,
    format: t.format,
    durationSec: Math.round(t.durationMs / 1000),
    playCount: t.playCount,
    skipCount: t.skipCount,
    lastPlayedDaysAgo:
      t.lastPlayedAt && t.lastPlayedAt > 0
        ? Math.round((Date.now() - t.lastPlayedAt) / DAY_MS)
        : null,
    isFavorite: t.isFavorite,
  };
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

export async function executeAiTool(
  name: string,
  args: Record<string, unknown> = {},
  context?: AiToolContext
): Promise<{ result: Record<string, unknown>; action?: AiActionBadge }> {
  const lib = useLibraryStore.getState();
  const player = usePlayerStore.getState();
  const tracks = lib.tracks;

  switch (name) {
    case 'get_library_summary': {
      const totalListenMs = tracks.reduce((s, t) => s + t.totalListenMs, 0);
      const totalHours = totalListenMs / 3_600_000;
      let earliestTs: number | null = null;
      const fmtCounts: Record<string, number> = {};
      const genreCounts: Record<string, number> = {};
      for (const t of tracks) {
        const ref = t.firstPlayedAt || t.lastPlayedAt;
        if (ref && ref > 0 && (earliestTs === null || ref < earliestTs)) earliestTs = ref;
        const f = (t.format || 'AUDIO').toUpperCase();
        fmtCounts[f] = (fmtCounts[f] ?? 0) + 1;
        if (t.genre) genreCounts[t.genre] = (genreCounts[t.genre] ?? 0) + 1;
      }
      const spanDays = earliestTs ? Math.max(1, (Date.now() - earliestTs) / DAY_MS) : 0;
      const topGenres = Object.entries(genreCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([genre, count]) => ({ genre, count }));

      return {
        result: {
          totalTracks: tracks.length,
          totalArtists: lib.artists.length,
          totalAlbums: lib.albums.length,
          customPlaylistsCount: lib.customPlaylists.length,
          favoritesCount: tracks.filter((t) => t.isFavorite).length,
          neverPlayedCount: tracks.filter((t) => t.playCount === 0).length,
          totalHoursListened: Number(totalHours.toFixed(1)),
          hoursPerDay: spanDays > 0 ? Number((totalHours / spanDays).toFixed(2)) : 0,
          formats: fmtCounts,
          topGenres,
          hasGenreTags: topGenres.length > 0,
        },
      };
    }

    case 'query_tracks': {
      const now = Date.now();
      const q = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
      const artist = typeof args.artist === 'string' ? args.artist.trim().toLowerCase() : '';
      const album = typeof args.album === 'string' ? args.album.trim().toLowerCase() : '';
      const genre = typeof args.genre === 'string' ? args.genre.trim().toLowerCase() : '';
      const format = typeof args.format === 'string' ? args.format.trim().toUpperCase() : '';
      const favoriteOnly = args.favoriteOnly === true;
      const neverPlayedOnly = args.neverPlayedOnly === true;
      const minPlayCount = typeof args.minPlayCount === 'number' ? args.minPlayCount : undefined;
      const notPlayedSinceDays =
        typeof args.notPlayedSinceDays === 'number' ? args.notPlayedSinceDays : undefined;
      const playedWithinDays =
        typeof args.playedWithinDays === 'number' ? args.playedWithinDays : undefined;
      const minDurMs = typeof args.minDurationSec === 'number' ? args.minDurationSec * 1000 : undefined;
      const maxDurMs = typeof args.maxDurationSec === 'number' ? args.maxDurationSec * 1000 : undefined;
      const minYear = typeof args.minYear === 'number' ? args.minYear : undefined;
      const maxYear = typeof args.maxYear === 'number' ? args.maxYear : undefined;
      const sortBy = typeof args.sortBy === 'string' ? args.sortBy : 'playCount';
      const sortDesc = typeof args.sortDesc === 'boolean' ? args.sortDesc : true;
      const limit = Math.max(1, Math.min(80, typeof args.limit === 'number' ? Math.round(args.limit) : 40));

      let filtered = tracks.filter((t) => {
        if (q) {
          const hay = `${t.title} ${t.artist} ${t.album} ${t.genre ?? ''} ${t.folderName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (artist && !t.artist.toLowerCase().includes(artist)) return false;
        if (album && !t.album.toLowerCase().includes(album)) return false;
        if (genre && !(t.genre ?? '').toLowerCase().includes(genre)) return false;
        if (format && (t.format || '').toUpperCase() !== format) return false;
        if (favoriteOnly && !t.isFavorite) return false;
        if (neverPlayedOnly && t.playCount > 0) return false;
        if (minPlayCount !== undefined && t.playCount < minPlayCount) return false;
        if (notPlayedSinceDays !== undefined) {
          const cutoff = now - notPlayedSinceDays * DAY_MS;
          if (t.lastPlayedAt && t.lastPlayedAt >= cutoff) return false;
        }
        if (playedWithinDays !== undefined) {
          const cutoff = now - playedWithinDays * DAY_MS;
          if (!t.lastPlayedAt || t.lastPlayedAt < cutoff) return false;
        }
        if (minDurMs !== undefined && t.durationMs < minDurMs) return false;
        if (maxDurMs !== undefined && t.durationMs > maxDurMs) return false;
        if (minYear !== undefined && (t.year <= 0 || t.year < minYear)) return false;
        if (maxYear !== undefined && (t.year <= 0 || t.year > maxYear)) return false;
        return true;
      });

      if (sortBy === 'random') {
        filtered = [...filtered];
        for (let i = filtered.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [filtered[i], filtered[j]] = [filtered[j], filtered[i]];
        }
      } else {
        filtered = [...filtered].sort((a, b) => {
          let cmp = 0;
          if (sortBy === 'playCount') cmp = a.playCount - b.playCount;
          else if (sortBy === 'skipCount') cmp = a.skipCount - b.skipCount;
          else if (sortBy === 'recent') cmp = (a.lastPlayedAt ?? 0) - (b.lastPlayedAt ?? 0);
          else if (sortBy === 'oldest') cmp = (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0);
          else if (sortBy === 'duration') cmp = a.durationMs - b.durationMs;
          else if (sortBy === 'dateAdded') cmp = a.dateAdded - b.dateAdded;
          else cmp = a.title.localeCompare(b.title);
          return sortDesc ? -cmp : cmp;
        });
      }

      return {
        result: {
          totalMatched: filtered.length,
          returned: Math.min(filtered.length, limit),
          tracks: filtered.slice(0, limit).map(compactTrack),
        },
      };
    }

    case 'get_listening_by_time': {
      const period = typeof args.period === 'string' ? args.period : 'late_night';
      const [startH, endH] =
        period === 'morning'
          ? [5, 12]
          : period === 'afternoon'
            ? [12, 17]
            : period === 'evening'
              ? [17, 22]
              : [22, 5];
      const days = typeof args.days === 'number' ? args.days : 0;
      const limit = Math.max(1, Math.min(60, typeof args.limit === 'number' ? Math.round(args.limit) : 25));
      const hits = await getTracksPlayedInTimeWindow(startH, endH, days, limit);
      const items = hits
        .map((h) => {
          const t = lib.trackMap[h.trackId];
          if (!t) return null;
          return { ...compactTrack(t), windowPlays: h.windowPlays };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      return {
        result: {
          period,
          windowHours: `${startH}:00-${endH}:00`,
          tracks: items,
        },
      };
    }

    case 'get_listening_stats': {
      const totalPlays = tracks.reduce((s, t) => s + t.playCount, 0);
      const totalListenMs = tracks.reduce((s, t) => s + t.totalListenMs, 0);
      const totalHours = totalListenMs / 3_600_000;
      let earliestTs: number | null = null;
      const artistAgg = new Map<string, { name: string; plays: number; minutes: number }>();
      for (const t of tracks) {
        const ref = t.firstPlayedAt || t.lastPlayedAt;
        if (ref && ref > 0 && (earliestTs === null || ref < earliestTs)) earliestTs = ref;
        if (t.playCount <= 0) continue;
        const k = t.artist.toLowerCase();
        const prev = artistAgg.get(k);
        if (prev) {
          prev.plays += t.playCount;
          prev.minutes += t.totalListenMs / 60000;
        } else {
          artistAgg.set(k, { name: t.artist, plays: t.playCount, minutes: t.totalListenMs / 60000 });
        }
      }
      const spanDays = earliestTs ? Math.max(1, (Date.now() - earliestTs) / DAY_MS) : 0;
      const topArtists = Array.from(artistAgg.values())
        .sort((a, b) => b.plays - a.plays || b.minutes - a.minutes)
        .slice(0, 12)
        .map((a) => ({ name: a.name, plays: a.plays, minutes: Math.round(a.minutes) }));
      const topTracks = [...tracks]
        .filter((t) => t.playCount > 0)
        .sort((a, b) => b.playCount - a.playCount)
        .slice(0, 12)
        .map(compactTrack);
      const mostSkipped = [...tracks]
        .filter((t) => t.skipCount > 0)
        .sort((a, b) => b.skipCount - a.skipCount)
        .slice(0, 12)
        .map(compactTrack);

      return {
        result: {
          totalPlays,
          totalHoursListened: Number(totalHours.toFixed(1)),
          hoursPerDay: spanDays > 0 ? Number((totalHours / spanDays).toFixed(2)) : 0,
          spanDays: Math.max(0, Math.round(spanDays)),
          topArtists,
          topTracks,
          mostSkipped,
        },
      };
    }

    case 'list_playlists': {
      return {
        result: {
          customPlaylists: lib.customPlaylists.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            trackCount: p.trackCount,
            durationMin: Math.round(p.totalDurationMs / 60000),
          })),
          smartPlaylists: lib.smartPlaylists.map((p) => ({
            id: p.id,
            title: p.title,
            subtitle: p.subtitle,
            trackCount: p.trackCount,
          })),
        },
      };
    }

    case 'get_playlist_tracks': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      const limit = Math.max(1, Math.min(120, typeof args.limit === 'number' ? Math.round(args.limit) : 60));
      if (!pid) return { result: { error: 'Missing playlistId' } };
      const list = pid.startsWith('smart_')
        ? await getSmartPlaylistTracks(pid as SmartPlaylistId)
        : await getCustomPlaylistTracks(pid);
      return {
        result: {
          playlistId: pid,
          totalTracks: list.length,
          tracks: list.slice(0, limit).map(compactTrack),
        },
      };
    }

    case 'create_playlist': {
      const plName = typeof args.name === 'string' ? args.name.trim() : '';
      const desc = typeof args.description === 'string' ? args.description.trim() : '';
      const validIds = Array.from(new Set(asStringArray(args.trackIds).filter((id) => !!lib.trackMap[id])));
      if (!plName) return { result: { error: 'Playlist name is required' } };
      if (validIds.length === 0) return { result: { error: 'No valid track IDs provided' } };
      const placeholder = context?.placeholderPlaylistId
        ? lib.customPlaylists.find((p) => p.id === context.placeholderPlaylistId && p.isAiPlaceholder)
        : undefined;
      let targetId: string;
      let promotedPlaceholder = false;
      if (placeholder) {
        await lib.renamePlaylist(placeholder.id, plName, desc, { isAiPlaceholder: false });
        await lib.addManyToPlaylist(placeholder.id, validIds);
        context?.onPlaceholderPromoted?.();
        targetId = placeholder.id;
        promotedPlaceholder = true;
      } else {
        const pl = await lib.createPlaylist(plName, desc);
        await lib.addManyToPlaylist(pl.id, validIds);
        targetId = pl.id;
      }
      const totalMs = validIds.reduce((sum, id) => sum + (lib.trackMap[id]?.durationMs ?? 0), 0);
      return {
        result: {
          playlistId: targetId,
          name: plName,
          addedTracks: validIds.length,
          droppedInvalidIds: Math.max(0, asStringArray(args.trackIds).length - validIds.length),
          totalMinutes: Number((totalMs / 60000).toFixed(1)),
          promotedPlaceholder,
        },
        action: {
          type: 'playlist_created',
          playlistId: targetId,
          label: `Open "${plName}" (${validIds.length})`,
        },
      };
    }

    case 'add_tracks_to_playlist': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      const validIds = Array.from(new Set(asStringArray(args.trackIds).filter((id) => !!lib.trackMap[id])));
      if (!pid || pid.startsWith('smart_')) return { result: { error: 'Provide a valid custom playlistId' } };
      if (validIds.length === 0) return { result: { error: 'No valid track IDs provided' } };
      await lib.addManyToPlaylist(pid, validIds);
      const pl = useLibraryStore.getState().customPlaylists.find((p) => p.id === pid);
      return {
        result: { playlistId: pid, addedCount: validIds.length, name: pl?.name ?? pid },
        action: {
          type: 'playlist_updated',
          playlistId: pid,
          label: `Open "${pl?.name ?? 'Playlist'}"`,
        },
      };
    }

    case 'remove_tracks_from_playlist': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      const ids = asStringArray(args.trackIds);
      if (!pid || pid.startsWith('smart_')) return { result: { error: 'Provide a valid custom playlistId' } };
      for (const tid of ids) {
        await lib.removeFromPlaylist(pid, tid);
      }
      const pl = useLibraryStore.getState().customPlaylists.find((p) => p.id === pid);
      return {
        result: { playlistId: pid, removedCount: ids.length, name: pl?.name ?? pid },
        action: {
          type: 'playlist_updated',
          playlistId: pid,
          label: `Open "${pl?.name ?? 'Playlist'}"`,
        },
      };
    }

    case 'rename_playlist': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      const newName = typeof args.name === 'string' ? args.name.trim() : '';
      const desc = typeof args.description === 'string' ? args.description.trim() : undefined;
      if (!pid || pid.startsWith('smart_') || !newName) {
        return { result: { error: 'Valid custom playlistId and name are required' } };
      }
      const prev = lib.customPlaylists.find((p) => p.id === pid);
      await lib.renamePlaylist(pid, newName, desc ?? prev?.description ?? '');
      return {
        result: { playlistId: pid, name: newName },
        action: {
          type: 'playlist_updated',
          playlistId: pid,
          label: `Open "${newName}"`,
        },
      };
    }

    case 'delete_playlist': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      if (!pid || pid.startsWith('smart_')) return { result: { error: 'Provide a valid custom playlistId' } };
      await lib.deletePlaylist(pid);
      return {
        result: { deleted: true, playlistId: pid },
        action: { type: 'playlist_deleted', label: 'Playlist deleted' },
      };
    }

    case 'play_playlist_or_tracks': {
      const pid = typeof args.playlistId === 'string' ? args.playlistId : '';
      const shuffle = args.shuffle === true;
      let targetTracks: Track[] = [];
      let label = 'Now Playing';
      if (pid) {
        targetTracks = pid.startsWith('smart_')
          ? await getSmartPlaylistTracks(pid as SmartPlaylistId)
          : await getCustomPlaylistTracks(pid);
        const pl = lib.customPlaylists.find((p) => p.id === pid);
        const spl = lib.smartPlaylists.find((p) => p.id === pid);
        label = `Playing "${pl?.name ?? spl?.title ?? 'Playlist'}"`;
      } else {
        const ids = asStringArray(args.trackIds);
        targetTracks = ids.map((id) => lib.trackMap[id]).filter((t): t is Track => !!t);
        label = `Playing ${targetTracks.length} tracks`;
      }
      if (targetTracks.length === 0) return { result: { error: 'No playable tracks found' } };
      if (shuffle) player.playShuffled(targetTracks);
      else player.playTracks(targetTracks, 0);
      return {
        result: { playing: true, trackCount: targetTracks.length, shuffle },
        action: { type: 'playing', label },
      };
    }

    case 'toggle_favorite': {
      const tid = typeof args.trackId === 'string' ? args.trackId : '';
      const t = lib.trackMap[tid];
      if (!t) return { result: { error: 'Track not found' } };
      const wantFav = typeof args.favorite === 'boolean' ? args.favorite : !t.isFavorite;
      if (t.isFavorite !== wantFav) {
        await lib.toggleFavorite(tid);
      }
      return { result: { trackId: tid, title: t.title, isFavorite: wantFav } };
    }

    default:
      return { result: { error: `Unknown tool: ${name}` } };
  }
}

export function describeToolStatus(name: string): string {
  switch (name) {
    case 'get_library_summary':
      return 'Checking library summary…';
    case 'query_tracks':
      return 'Searching your songs…';
    case 'get_listening_by_time':
      return 'Checking listening times…';
    case 'get_listening_stats':
      return 'Reading listening stats…';
    case 'list_playlists':
      return 'Listing playlists…';
    case 'get_playlist_tracks':
      return 'Reading playlist tracks…';
    case 'create_playlist':
      return 'Creating playlist…';
    case 'add_tracks_to_playlist':
      return 'Adding songs to playlist…';
    case 'remove_tracks_from_playlist':
      return 'Removing songs from playlist…';
    case 'rename_playlist':
      return 'Renaming playlist…';
    case 'delete_playlist':
      return 'Deleting playlist…';
    case 'play_playlist_or_tracks':
      return 'Starting playback…';
    case 'toggle_favorite':
      return 'Updating favorite…';
    default:
      return 'Working…';
  }
}
