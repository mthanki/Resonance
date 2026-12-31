export type EnhancementPreset =
  | 'headphone_balanced'
  | 'speaker_curve'
  | 'dynamic_surround'
  | 'warm'
  | 'detailed'
  | 'custom';

export type OutputDeviceType = 'headphones' | 'bluetooth' | 'usb' | 'speaker';

export type RepeatMode = 'off' | 'all' | 'one';

export interface ScannedTrack {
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
}

export interface QueueTrackPayload {
  id: string;
  title: string;
  artist: string;
  album: string;
  contentUri: string;
  artworkUri?: string | null;
  durationMs: number;
}

export interface EnhancementConfig {
  enabled: boolean;
  preset: EnhancementPreset;
  intensity: number; // 0..1
  volumeLeveler: boolean;
  surroundEnabled: boolean;
  surroundStrength: number; // 0..1
  bassBoostEnabled: boolean;
  bassBoostStrength: number; // 0..1
  customBands10: number[]; // length 10, -12..+12 dB
  autoSwitchOutput: boolean;
}

export interface EnhancementSupport {
  supportsDynamicsProcessing: boolean;
  usingDynamicsProcessing: boolean;
  apiLevel: number;
  audioSessionId: number;
  outputDevice: OutputDeviceType;
}

export interface PlaybackSnapshot {
  isPlaying: boolean;
  isBuffering: boolean;
  positionMs: number;
  durationMs: number;
  currentTrackId: string | null;
  currentIndex: number;
  queueLength: number;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  sleepTimerSeconds: number;
  outputDevice: OutputDeviceType;
}

export interface TrackTransitionEvent {
  trackId: string | null;
  index: number;
  reason: number;
}

export interface PlaybackErrorEvent {
  trackId: string | null;
  errorCode: string;
  message: string;
}

export interface ArtworkPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  accent: string;
  surface: string;
}

export interface AudioSpectrumEvent {
  bands: number[]; // length 16, normalized 0..1 from real FFT PCM audio
  bass: number;    // 0..1 low-frequency energy
  energy: number;  // 0..1 overall RMS loudness
}
