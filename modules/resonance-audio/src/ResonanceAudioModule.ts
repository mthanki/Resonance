import { requireOptionalNativeModule } from 'expo-modules-core';
import type {
  ArtworkPalette,
  AudioSpectrumEvent,
  EnhancementConfig,
  EnhancementSupport,
  OutputDeviceType,
  PlaybackErrorEvent,
  PlaybackSnapshot,
  QueueTrackPayload,
  RepeatMode,
  ScannedTrack,
  TrackTransitionEvent,
} from './types';

type ResonanceNativeEvents = {
  onPlaybackState: (snapshot: PlaybackSnapshot) => void;
  onTrackTransition: (event: TrackTransitionEvent) => void;
  onLibraryChanged: (event: { timestamp: number }) => void;
  onOutputDeviceChanged: (event: { outputDevice: OutputDeviceType }) => void;
  onSleepTimerTick: (event: { remainingSeconds: number }) => void;
  onPlaybackError: (event: PlaybackErrorEvent) => void;
  onAudioSpectrum: (event: AudioSpectrumEvent) => void;
};

interface ResonanceNativeModuleInterface {
  hasAudioPermission(): boolean;
  getDebugLogs(): string;
  clearDebugLogs(): void;
  logFromJs(level: 'i' | 'w' | 'e', component: string, message: string): void;
  scanMediaStore(options: { minDurationMs?: number; excludedFolders?: string[] }): Promise<ScannedTrack[]>;
  scanSafFolder(treeUri: string, minDurationMs: number): Promise<ScannedTrack[]>;
  getAlbumArtUri(contentUri: string, trackId: string): Promise<string | null>;
  getArtworkColors(artworkUri: string): Promise<ArtworkPalette | null>;
  deleteTracks(contentUris: string[]): Promise<boolean>;
  startLibraryObserver(): void;
  stopLibraryObserver(): void;
  getOutputDeviceType(): OutputDeviceType;
  getEnhancementSupport(): EnhancementSupport;
  setEnhancementConfig(config: EnhancementConfig): boolean;
  setQueueAndPlay(tracks: QueueTrackPayload[], startIndex: number, startPositionMs: number): void;
  updateQueue(tracks: QueueTrackPayload[]): void;
  addToQueueNext(track: QueueTrackPayload): void;
  addToQueueEnd(track: QueueTrackPayload): void;
  play(): void;
  pause(): void;
  togglePlayPause(): void;
  seekTo(positionMs: number): void;
  skipToNext(): void;
  skipToPrevious(): void;
  skipToIndex(index: number): void;
  setRepeatMode(mode: RepeatMode): void;
  setShuffleEnabled(enabled: boolean): void;
  setPauseOnDisconnect(enabled: boolean): void;
  setSleepTimer(minutes: number): void;
  setPlaybackSpeedPitch(speed: number, pitch: number): void;
  setReverbPreset(preset: number): void;
  setCrossfadeSeconds(seconds: number): void;
  setVisualizerEnabled(enabled: boolean): void;
  stopAndClear(): void;
  getPlaybackState(): PlaybackSnapshot;
  addListener<K extends keyof ResonanceNativeEvents>(
    eventName: K,
    listener: ResonanceNativeEvents[K]
  ): { remove: () => void };
}

const nativeModule = requireOptionalNativeModule<ResonanceNativeModuleInterface>('ResonanceAudio');

export const isNativeAudioAvailable = nativeModule !== null;

const EMPTY_STATE: PlaybackSnapshot = {
  isPlaying: false,
  isBuffering: false,
  positionMs: 0,
  durationMs: 0,
  currentTrackId: null,
  currentIndex: 0,
  queueLength: 0,
  repeatMode: 'off',
  shuffleEnabled: false,
  sleepTimerSeconds: 0,
  outputDevice: 'headphones',
};

const EMPTY_SUPPORT: EnhancementSupport = {
  supportsDynamicsProcessing: false,
  usingDynamicsProcessing: false,
  apiLevel: 0,
  audioSessionId: 0,
  outputDevice: 'headphones',
};

export const ResonanceAudio = {
  isAvailable: isNativeAudioAvailable,

  hasAudioPermission(): boolean {
    return nativeModule ? nativeModule.hasAudioPermission() : false;
  },

  getDebugLogs(): string {
    return nativeModule ? nativeModule.getDebugLogs() : 'Native module unavailable.';
  },

  clearDebugLogs(): void {
    nativeModule?.clearDebugLogs();
  },

  logFromJs(level: 'i' | 'w' | 'e', component: string, message: string): void {
    nativeModule?.logFromJs(level, component, message);
  },

  async scanMediaStore(options: { minDurationMs?: number; excludedFolders?: string[] } = {}): Promise<ScannedTrack[]> {
    if (!nativeModule) return [];
    return nativeModule.scanMediaStore(options);
  },

  async scanSafFolder(treeUri: string, minDurationMs = 15000): Promise<ScannedTrack[]> {
    if (!nativeModule) return [];
    return nativeModule.scanSafFolder(treeUri, minDurationMs);
  },

  async getAlbumArtUri(contentUri: string, trackId: string): Promise<string | null> {
    if (!nativeModule) return null;
    return nativeModule.getAlbumArtUri(contentUri, trackId);
  },

  async getArtworkColors(artworkUri: string): Promise<ArtworkPalette | null> {
    if (!nativeModule || !artworkUri) return null;
    try {
      return await nativeModule.getArtworkColors(artworkUri);
    } catch {
      return null;
    }
  },

  async deleteTracks(contentUris: string[]): Promise<boolean> {
    if (!nativeModule || contentUris.length === 0) return false;
    return nativeModule.deleteTracks(contentUris);
  },

  startLibraryObserver(): void {
    nativeModule?.startLibraryObserver();
  },

  stopLibraryObserver(): void {
    nativeModule?.stopLibraryObserver();
  },

  getOutputDeviceType(): OutputDeviceType {
    return nativeModule ? nativeModule.getOutputDeviceType() : 'headphones';
  },

  getEnhancementSupport(): EnhancementSupport {
    return nativeModule ? nativeModule.getEnhancementSupport() : EMPTY_SUPPORT;
  },

  setEnhancementConfig(config: EnhancementConfig): boolean {
    return nativeModule ? nativeModule.setEnhancementConfig(config) : false;
  },

  setQueueAndPlay(tracks: QueueTrackPayload[], startIndex = 0, startPositionMs = 0): void {
    nativeModule?.setQueueAndPlay(tracks, startIndex, startPositionMs);
  },

  updateQueue(tracks: QueueTrackPayload[]): void {
    nativeModule?.updateQueue(tracks);
  },

  addToQueueNext(track: QueueTrackPayload): void {
    nativeModule?.addToQueueNext(track);
  },

  addToQueueEnd(track: QueueTrackPayload): void {
    nativeModule?.addToQueueEnd(track);
  },

  play(): void {
    nativeModule?.play();
  },

  pause(): void {
    nativeModule?.pause();
  },

  togglePlayPause(): void {
    nativeModule?.togglePlayPause();
  },

  seekTo(positionMs: number): void {
    nativeModule?.seekTo(positionMs);
  },

  skipToNext(): void {
    nativeModule?.skipToNext();
  },

  skipToPrevious(): void {
    nativeModule?.skipToPrevious();
  },

  skipToIndex(index: number): void {
    nativeModule?.skipToIndex(index);
  },

  setRepeatMode(mode: RepeatMode): void {
    nativeModule?.setRepeatMode(mode);
  },

  setShuffleEnabled(enabled: boolean): void {
    nativeModule?.setShuffleEnabled(enabled);
  },

  setPauseOnDisconnect(enabled: boolean): void {
    nativeModule?.setPauseOnDisconnect(enabled);
  },

  setSleepTimer(minutes: number): void {
    nativeModule?.setSleepTimer(minutes);
  },

  setPlaybackSpeedPitch(speed: number, pitch: number): void {
    nativeModule?.setPlaybackSpeedPitch(speed, pitch);
  },

  setReverbPreset(preset: number): void {
    nativeModule?.setReverbPreset(preset);
  },

  setCrossfadeSeconds(seconds: number): void {
    nativeModule?.setCrossfadeSeconds(seconds);
  },

  setVisualizerEnabled(enabled: boolean): void {
    nativeModule?.setVisualizerEnabled(enabled);
  },

  stopAndClear(): void {
    nativeModule?.stopAndClear();
  },

  getPlaybackState(): PlaybackSnapshot {
    return nativeModule ? nativeModule.getPlaybackState() : EMPTY_STATE;
  },

  addListener<K extends keyof ResonanceNativeEvents>(
    eventName: K,
    listener: ResonanceNativeEvents[K]
  ): { remove: () => void } {
    if (!nativeModule) {
      return { remove: () => {} };
    }
    return nativeModule.addListener(eventName, listener);
  },
};
