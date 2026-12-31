import type { EnhancementConfig, EnhancementPreset, OutputDeviceType, RepeatMode } from '../../modules/resonance-audio';

export type { EnhancementConfig, EnhancementPreset, OutputDeviceType, RepeatMode };

export interface Track {
  id: string;
  mediaStoreId: string;
  title: string;
  artist: string;
  album: string;
  albumId: string;
  durationMs: number;
  dateAdded: number;
  dateModified: number;
  sizeBytes: number;
  mimeType: string;
  format: string;
  bitrateKbps: number;
  trackNumber: number;
  year: number;
  genre?: string;
  albumArtist?: string;
  composer?: string;
  folderPath: string;
  folderName: string;
  contentUri: string;
  source: 'mediastore' | 'saf';
  artworkUri: string | null;
  playCount: number;
  skipCount: number;
  totalListenMs: number;
  lastPlayedAt: number | null;
  firstPlayedAt: number | null;
  isFavorite: boolean;
}

export interface AlbumSummary {
  key: string;
  title: string;
  artist: string;
  year: number;
  trackCount: number;
  durationMs: number;
  artworkUri: string | null;
  sampleTrackId: string;
  sampleContentUri: string;
}

export interface ArtistSummary {
  key: string;
  name: string;
  albumCount: number;
  trackCount: number;
  durationMs: number;
  artworkUri: string | null;
  sampleTrackId: string;
  sampleContentUri: string;
}

export interface FolderSummary {
  key: string;
  name: string;
  path: string;
  trackCount: number;
  durationMs: number;
  sampleTrackId: string;
  sampleContentUri: string;
}

export type SmartPlaylistId =
  | 'smart_most_played'
  | 'smart_recently_played'
  | 'smart_never_played'
  | 'smart_recently_added'
  | 'smart_favorites'
  | 'smart_heavy_rotation'
  | 'smart_forgotten_favorites'
  | 'smart_long_tracks';

export interface SmartPlaylistInfo {
  id: SmartPlaylistId;
  title: string;
  subtitle: string;
  icon: string;
  accent: string;
  trackCount: number;
}

export interface CustomPlaylist {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  trackCount: number;
  totalDurationMs: number;
  isAiPlaceholder?: boolean;
  hasAiConversation?: boolean;
}

export interface AiActionBadge {
  type: 'playlist_created' | 'playlist_updated' | 'playlist_deleted' | 'playing';
  playlistId?: string;
  label: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AiActionBadge[];
  isError?: boolean;
  retryPrompt?: string;
}

export type TrackSortKey = 'title' | 'artist' | 'dateAdded' | 'duration' | 'playCount';

export interface AppSettings {
  enhancement: EnhancementConfig;
  minDurationSeconds: number;
  excludedFolders: string[];
  safFolderUris: string[];
  pauseOnDisconnect: boolean;
  showAudioMetadata: boolean;
  sortKey: TrackSortKey;
  sortDesc: boolean;
  pinnedTileIds: string[];
  hiddenTileIds: string[];
  aiApiKey: string;
  aiModel: string;
}
