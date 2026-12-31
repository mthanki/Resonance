import { create } from 'zustand';
import { ResonanceAudio, type ScannedTrack } from '../../modules/resonance-audio';
import {
  addTrackToPlaylist,
  addTracksToPlaylist,
  createCustomPlaylist,
  deleteArtistImage,
  deleteCustomPlaylist,
  deleteTracksFromDb,
  getAllArtistImages,
  getAllTracks,
  getCustomPlaylists,
  getSmartPlaylistSummaries,
  getSmartPlaylistTracks,
  removeTrackFromPlaylist,
  renameCustomPlaylist,
  syncScannedTracks,
  toggleTrackFavorite,
  updateTrackArtworkUri,
  updateTrackMetadata,
} from '@/db/database';
import { checkAudioStoragePermission, requestAudioStoragePermission } from '@/services/permissions';
import type {
  AlbumSummary,
  ArtistSummary,
  CustomPlaylist,
  FolderSummary,
  SmartPlaylistInfo,
  Track,
  TrackSortKey,
} from '@/types/music';
import { useSettingsStore } from './useSettingsStore';

function buildDerivedCollections(tracks: Track[]) {
  const albumMap = new Map<string, AlbumSummary>();
  const artistMap = new Map<string, ArtistSummary & { albumSet: Set<string> }>();
  const folderMap = new Map<string, FolderSummary>();

  for (const t of tracks) {
    const albKey = `${t.album.toLowerCase()}__${t.artist.toLowerCase()}`;
    const existingAlb = albumMap.get(albKey);
    if (existingAlb) {
      existingAlb.trackCount++;
      existingAlb.durationMs += t.durationMs;
      if (!existingAlb.artworkUri && t.artworkUri) existingAlb.artworkUri = t.artworkUri;
      if (t.year > existingAlb.year) existingAlb.year = t.year;
    } else {
      albumMap.set(albKey, {
        key: albKey,
        title: t.album,
        artist: t.artist,
        year: t.year,
        trackCount: 1,
        durationMs: t.durationMs,
        artworkUri: t.artworkUri,
        sampleTrackId: t.id,
        sampleContentUri: t.contentUri,
      });
    }

    const artKey = t.artist.toLowerCase();
    const existingArt = artistMap.get(artKey);
    if (existingArt) {
      existingArt.trackCount++;
      existingArt.durationMs += t.durationMs;
      existingArt.albumSet.add(t.album.toLowerCase());
      existingArt.albumCount = existingArt.albumSet.size;
      if (!existingArt.artworkUri && t.artworkUri) existingArt.artworkUri = t.artworkUri;
    } else {
      artistMap.set(artKey, {
        key: artKey,
        name: t.artist,
        albumCount: 1,
        trackCount: 1,
        durationMs: t.durationMs,
        artworkUri: t.artworkUri,
        sampleTrackId: t.id,
        sampleContentUri: t.contentUri,
        albumSet: new Set([t.album.toLowerCase()]),
      });
    }

    const foldKey = t.folderPath || t.folderName;
    const existingFold = folderMap.get(foldKey);
    if (existingFold) {
      existingFold.trackCount++;
      existingFold.durationMs += t.durationMs;
    } else {
      folderMap.set(foldKey, {
        key: foldKey,
        name: t.folderName,
        path: t.folderPath || t.folderName,
        trackCount: 1,
        durationMs: t.durationMs,
        sampleTrackId: t.id,
        sampleContentUri: t.contentUri,
      });
    }
  }

  return {
    albums: Array.from(albumMap.values()).sort((a, b) => a.title.localeCompare(b.title)),
    artists: Array.from(artistMap.values())
      .map(({ albumSet: _ignore, ...rest }) => rest)
      .sort((a, b) => a.name.localeCompare(b.name)),
    folders: Array.from(folderMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function sortTracks(tracks: Track[], key: TrackSortKey, desc: boolean): Track[] {
  const sorted = [...tracks].sort((a, b) => {
    switch (key) {
      case 'artist':
        return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
      case 'dateAdded':
        return a.dateAdded - b.dateAdded;
      case 'duration':
        return a.durationMs - b.durationMs;
      case 'playCount':
        return a.playCount - b.playCount || (a.lastPlayedAt ?? 0) - (b.lastPlayedAt ?? 0);
      case 'title':
      default:
        return a.title.localeCompare(b.title);
    }
  });
  return desc ? sorted.reverse() : sorted;
}

const artInFlight = new Set<string>();
const artFailed = new Set<string>();
const artQueue: Array<{ trackId: string; contentUri: string }> = [];
const artPendingUpdates: Record<string, string> = {};
let artActiveWorkers = 0;
let artFlushTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_ART_CONCURRENCY = 3;

function scheduleArtFlush(setFn: (updater: (s: LibraryState) => Partial<LibraryState>) => void) {
  if (artFlushTimer) return;
  artFlushTimer = setTimeout(() => {
    artFlushTimer = null;
    const keys = Object.keys(artPendingUpdates);
    if (keys.length === 0) return;
    const batch = { ...artPendingUpdates };
    for (const k of keys) delete artPendingUpdates[k];
    setFn((s) => ({ artworkMap: { ...s.artworkMap, ...batch } }));
  }, 300);
}

function drainArtQueue(setFn: (updater: (s: LibraryState) => Partial<LibraryState>) => void) {
  while (artActiveWorkers < MAX_ART_CONCURRENCY && artQueue.length > 0) {
    const item = artQueue.shift()!;
    artActiveWorkers++;
    void ResonanceAudio.getAlbumArtUri(item.contentUri, item.trackId)
      .then((uri) => {
        if (uri) {
          artPendingUpdates[item.trackId] = uri;
          scheduleArtFlush(setFn);
          void updateTrackArtworkUri(item.trackId, uri);
        } else {
          artFailed.add(item.trackId);
        }
      })
      .catch(() => {
        artFailed.add(item.trackId);
      })
      .finally(() => {
        artInFlight.delete(item.trackId);
        artActiveWorkers--;
        drainArtQueue(setFn);
      });
  }
}

interface LibraryState {
  tracks: Track[];
  trackMap: Record<string, Track>;
  artworkMap: Record<string, string>;
  artistImageMap: Record<string, string>;
  albums: AlbumSummary[];
  artists: ArtistSummary[];
  folders: FolderSummary[];
  smartPlaylists: SmartPlaylistInfo[];
  customPlaylists: CustomPlaylist[];
  recentlyPlayed: Track[];
  mostPlayed: Track[];
  hasPermission: boolean;
  isScanning: boolean;
  scanSource: 'none' | 'silent' | 'button' | 'pull';
  lastScanCount: number | null;
  scanError: string | null;
  loaded: boolean;

  loadFromDb: () => Promise<void>;
  refreshPlaylists: () => Promise<void>;
  ensurePermissionAndScan: (promptUser?: boolean) => Promise<void>;
  scanAllStorage: (options?: { source?: 'silent' | 'button' | 'pull' }) => Promise<void>;
  scanAdditionalSafFolder: (treeUri: string) => Promise<number>;
  ensureArtworkLoaded: (trackId: string, contentUri: string) => void;
  toggleFavorite: (trackId: string) => Promise<void>;
  updateTrackMeta: (
    trackId: string,
    meta: { title: string; artist: string; album: string; year: number; trackNumber: number; artworkUri?: string | null }
  ) => Promise<void>;
  createPlaylist: (
    name: string,
    description?: string,
    options?: { isAiPlaceholder?: boolean }
  ) => Promise<CustomPlaylist>;
  renamePlaylist: (
    id: string,
    name: string,
    description?: string,
    options?: { isAiPlaceholder?: boolean }
  ) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  addManyToPlaylist: (playlistId: string, trackIds: string[]) => Promise<void>;
  removeFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  deleteTracksFromDevice: (tracksToDelete: Track[]) => Promise<boolean>;
  setArtistImageLocal: (artistName: string, imageUri: string) => Promise<void>;
  clearArtistImageLocal: (artistName: string) => Promise<void>;
  applyTrackStatsLocally: (trackId: string, patch: Partial<Track>) => void;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  tracks: [],
  trackMap: {},
  artworkMap: {},
  artistImageMap: {},
  albums: [],
  artists: [],
  folders: [],
  smartPlaylists: [],
  customPlaylists: [],
  recentlyPlayed: [],
  mostPlayed: [],
  hasPermission: false,
  isScanning: false,
  scanSource: 'none',
  lastScanCount: null,
  scanError: null,
  loaded: false,

  loadFromDb: async () => {
    const [tracks, smartPlaylists, customPlaylists, recentlyPlayed, mostPlayed, perm, artistImageMap] =
      await Promise.all([
        getAllTracks(),
        getSmartPlaylistSummaries(),
        getCustomPlaylists(),
        getSmartPlaylistTracks('smart_recently_played'),
        getSmartPlaylistTracks('smart_most_played'),
        checkAudioStoragePermission(),
        getAllArtistImages(),
      ]);
    const trackMap: Record<string, Track> = {};
    const artworkMap: Record<string, string> = {};
    for (const t of tracks) {
      trackMap[t.id] = t;
      if (t.artworkUri && t.artworkUri.includes('_hq.jpg')) artworkMap[t.id] = t.artworkUri;
    }
    const derived = buildDerivedCollections(tracks);
    set({
      tracks,
      trackMap,
      artworkMap,
      artistImageMap,
      ...derived,
      smartPlaylists,
      customPlaylists,
      recentlyPlayed: recentlyPlayed.slice(0, 12),
      mostPlayed: mostPlayed.slice(0, 15),
      hasPermission: perm,
      loaded: true,
    });
  },

  refreshPlaylists: async () => {
    const [smartPlaylists, customPlaylists, recentlyPlayed, mostPlayed] = await Promise.all([
      getSmartPlaylistSummaries(),
      getCustomPlaylists(),
      getSmartPlaylistTracks('smart_recently_played'),
      getSmartPlaylistTracks('smart_most_played'),
    ]);
    set({
      smartPlaylists,
      customPlaylists,
      recentlyPlayed: recentlyPlayed.slice(0, 12),
      mostPlayed: mostPlayed.slice(0, 15),
    });
  },

  ensurePermissionAndScan: async (promptUser = false) => {
    const hasPerm = promptUser
      ? await requestAudioStoragePermission()
      : await checkAudioStoragePermission();
    set({ hasPermission: hasPerm });
    if (hasPerm) {
      ResonanceAudio.startLibraryObserver();
      await get().scanAllStorage();
    }
  },

  scanAllStorage: async (options) => {
    const source = options?.source ?? 'silent';
    if (get().isScanning) {
      // If user taps refresh or pulls while a silent launch scan is running, surface the loader gently
      if (source !== 'silent' && get().scanSource === 'silent') {
        set({ scanSource: source });
      }
      return;
    }
    set({ isScanning: true, scanSource: source, scanError: null });
    try {
      const settings = useSettingsStore.getState().settings;
      const minDurationMs = settings.minDurationSeconds * 1000;
      let allScanned: ScannedTrack[] = [];

      if (ResonanceAudio.isAvailable) {
        const msTracks = await ResonanceAudio.scanMediaStore({
          minDurationMs,
          excludedFolders: settings.excludedFolders,
        });
        allScanned = [...msTracks];

        for (const treeUri of settings.safFolderUris) {
          try {
            const safTracks = await ResonanceAudio.scanSafFolder(treeUri, minDurationMs);
            allScanned.push(...safTracks);
          } catch {
            // Keep scanning remaining folders even if one SAF grant expired
          }
        }
        await syncScannedTracks(allScanned, 'all');
      }

      await get().loadFromDb();
      set({ lastScanCount: get().tracks.length, isScanning: false, scanSource: 'none' });
    } catch (err) {
      set({
        isScanning: false,
        scanSource: 'none',
        scanError: err instanceof Error ? err.message : 'Unable to scan device storage.',
      });
    }
  },

  scanAdditionalSafFolder: async (treeUri) => {
    const settings = useSettingsStore.getState().settings;
    const minDurationMs = settings.minDurationSeconds * 1000;
    await useSettingsStore.getState().addSafFolderUri(treeUri);
    const safTracks = await ResonanceAudio.scanSafFolder(treeUri, minDurationMs);
    if (safTracks.length > 0) {
      await syncScannedTracks(safTracks, 'saf');
      await get().loadFromDb();
    }
    return safTracks.length;
  },

  ensureArtworkLoaded: (trackId, contentUri) => {
    if (!ResonanceAudio.isAvailable) return;
    if (get().artworkMap[trackId] || artInFlight.has(trackId) || artFailed.has(trackId)) return;
    // Cap pending queue so fast scrolling never piles up hundreds of stale requests
    if (artQueue.length > 40) return;
    artInFlight.add(trackId);
    artQueue.push({ trackId, contentUri });
    drainArtQueue(set);
  },

  toggleFavorite: async (trackId) => {
    const curr = get().trackMap[trackId];
    if (!curr) return;
    const nextFav = !curr.isFavorite;
    const updated = { ...curr, isFavorite: nextFav };
    set((s) => ({
      trackMap: { ...s.trackMap, [trackId]: updated },
      tracks: s.tracks.map((t) => (t.id === trackId ? updated : t)),
      recentlyPlayed: s.recentlyPlayed.map((t) => (t.id === trackId ? updated : t)),
    }));
    await toggleTrackFavorite(trackId, nextFav);
    await get().refreshPlaylists();
  },

  updateTrackMeta: async (trackId, meta) => {
    const curr = get().trackMap[trackId];
    if (!curr) return;
    await updateTrackMetadata(trackId, meta);
    const nextArt = meta.artworkUri !== undefined ? meta.artworkUri : curr.artworkUri;
    const updated: Track = {
      ...curr,
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      year: meta.year,
      trackNumber: meta.trackNumber,
      artworkUri: nextArt,
    };
    const nextTracks = get().tracks.map((t) => (t.id === trackId ? updated : t));
    const nextArtworkMap = { ...get().artworkMap };
    if (nextArt) {
      nextArtworkMap[trackId] = nextArt;
      artFailed.delete(trackId);
    } else if (meta.artworkUri === null) {
      delete nextArtworkMap[trackId];
      artFailed.delete(trackId);
    }
    const derived = buildDerivedCollections(nextTracks);
    set((s) => ({
      tracks: nextTracks,
      trackMap: { ...s.trackMap, [trackId]: updated },
      artworkMap: nextArtworkMap,
      ...derived,
      recentlyPlayed: s.recentlyPlayed.map((t) => (t.id === trackId ? updated : t)),
      mostPlayed: s.mostPlayed.map((t) => (t.id === trackId ? updated : t)),
    }));
  },

  createPlaylist: async (name, description = '', options) => {
    const pl = await createCustomPlaylist(name, description, options);
    await get().refreshPlaylists();
    return pl;
  },

  renamePlaylist: async (id, name, description = '', options) => {
    await renameCustomPlaylist(id, name, description, options);
    await get().refreshPlaylists();
  },

  deletePlaylist: async (id) => {
    const { useAiSessionStore } = await import('./useAiSessionStore');
    useAiSessionStore.getState().cancel(id);
    await deleteCustomPlaylist(id);
    await get().refreshPlaylists();
  },

  addToPlaylist: async (playlistId, trackId) => {
    await addTrackToPlaylist(playlistId, trackId);
    await get().refreshPlaylists();
  },

  addManyToPlaylist: async (playlistId, trackIds) => {
    if (trackIds.length === 0) return;
    await addTracksToPlaylist(playlistId, trackIds);
    await get().refreshPlaylists();
  },

  removeFromPlaylist: async (playlistId, trackId) => {
    await removeTrackFromPlaylist(playlistId, trackId);
    await get().refreshPlaylists();
  },

  deleteTracksFromDevice: async (tracksToDelete) => {
    if (tracksToDelete.length === 0) return false;
    const uris = tracksToDelete.map((t) => t.contentUri).filter(Boolean);
    const ok = await ResonanceAudio.deleteTracks(uris);
    if (!ok) return false;
    const ids = tracksToDelete.map((t) => t.id);
    const idSet = new Set(ids);
    await deleteTracksFromDb(ids);
    const nextTracks = get().tracks.filter((t) => !idSet.has(t.id));
    const nextTrackMap = { ...get().trackMap };
    const nextArtworkMap = { ...get().artworkMap };
    for (const id of ids) {
      delete nextTrackMap[id];
      delete nextArtworkMap[id];
    }
    const derived = buildDerivedCollections(nextTracks);
    set((s) => ({
      tracks: nextTracks,
      trackMap: nextTrackMap,
      artworkMap: nextArtworkMap,
      ...derived,
      recentlyPlayed: s.recentlyPlayed.filter((t) => !idSet.has(t.id)),
      mostPlayed: s.mostPlayed.filter((t) => !idSet.has(t.id)),
    }));
    void import('./usePlayerStore').then(({ usePlayerStore }) => {
      usePlayerStore.getState().removeTrackIdsFromQueue(ids);
    });
    await get().refreshPlaylists();
    return true;
  },

  setArtistImageLocal: async (artistName, imageUri) => {
    const key = artistName.trim().toLowerCase();
    const { saveArtistImage } = await import('@/db/database');
    await saveArtistImage(artistName, imageUri);
    set((s) => ({ artistImageMap: { ...s.artistImageMap, [key]: imageUri } }));
  },

  clearArtistImageLocal: async (artistName) => {
    const key = artistName.trim().toLowerCase();
    await deleteArtistImage(artistName);
    set((s) => {
      const next = { ...s.artistImageMap };
      delete next[key];
      return { artistImageMap: next };
    });
  },

  applyTrackStatsLocally: (trackId, patch) => {
    const curr = get().trackMap[trackId];
    if (!curr) return;
    const updated = { ...curr, ...patch };
    set((s) => ({
      trackMap: { ...s.trackMap, [trackId]: updated },
      tracks: s.tracks.map((t) => (t.id === trackId ? updated : t)),
    }));
  },
}));
