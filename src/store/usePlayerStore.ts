import { create } from 'zustand';
import {
  ResonanceAudio,
  type OutputDeviceType,
  type PlaybackSnapshot,
  type QueueTrackPayload,
  type RepeatMode,
} from '../../modules/resonance-audio';
import { recordTrackPlay, recordTrackSkip } from '@/db/database';
import type { Track } from '@/types/music';
import { appLog } from '@/utils/logger';
import { useLibraryStore } from './useLibraryStore';

function toPayload(t: Track): QueueTrackPayload {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    contentUri: t.contentUri,
    artworkUri: t.artworkUri,
    durationMs: t.durationMs,
  };
}

// Track active listening time to avoid counting accidental 2-second skips as plays
let sessionTrackId: string | null = null;
let sessionTrackDurationMs = 0;
let sessionListenMs = 0;
let sessionLastTickMs = 0;
let sessionRecordedPlay = false;
let pendingSeekTargetMs: number | null = null;
let pendingSeekUntilMs = 0;
let pendingTrackId: string | null = null;
let pendingTrackUntilMs = 0;

function clearPendingSeek() {
  pendingSeekTargetMs = null;
  pendingSeekUntilMs = 0;
}

function setPendingTrack(trackId: string) {
  pendingTrackId = trackId;
  pendingTrackUntilMs = Date.now() + 3000;
}

function clearPendingTrack() {
  pendingTrackId = null;
  pendingTrackUntilMs = 0;
}

function resetSession(trackId: string | null, durationMs: number) {
  sessionTrackId = trackId;
  sessionTrackDurationMs = durationMs;
  sessionListenMs = 0;
  sessionLastTickMs = Date.now();
  sessionRecordedPlay = false;
}

function finalizeOutgoingSession(reasonIsManualSkip: boolean) {
  if (!sessionTrackId) return;
  const tid = sessionTrackId;
  const listened = sessionListenMs;
  if (!sessionRecordedPlay && reasonIsManualSkip && listened > 1500 && listened < 15000) {
    void recordTrackSkip(tid, listened)
      .then(() => {
        const curr = useLibraryStore.getState().trackMap[tid];
        if (curr) {
          useLibraryStore.getState().applyTrackStatsLocally(tid, {
            skipCount: curr.skipCount + 1,
            totalListenMs: curr.totalListenMs + listened,
          });
        }
      })
      .catch((err) => appLog.error('Player', 'recordTrackSkip failed', err));
  }
}

interface PlayerState {
  queue: Track[];
  currentIndex: number;
  currentTrackId: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  positionMs: number;
  durationMs: number;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  sleepTimerSeconds: number;
  outputDevice: OutputDeviceType;
  nowPlayingOpen: boolean;
  playbackError: string | null;

  playTracks: (tracks: Track[], startIndex?: number) => void;
  playShuffled: (tracks: Track[]) => void;
  playNext: (track: Track) => void;
  addToQueueEnd: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  removeTrackIdsFromQueue: (trackIds: string[]) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  togglePlayPause: () => void;
  seekTo: (positionMs: number) => void;
  skipToNext: () => void;
  skipToPrevious: () => void;
  skipToQueueIndex: (index: number) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  setSleepTimer: (minutes: number) => void;
  setNowPlayingOpen: (open: boolean) => void;
  handleNativeSnapshot: (snapshot: PlaybackSnapshot) => void;
  handleTrackTransition: (trackId: string | null, index: number, reason: number) => void;
  setOutputDevice: (device: OutputDeviceType) => void;
  setSleepTimerSeconds: (sec: number) => void;
  handlePlaybackError: (message: string) => void;
  clearPlaybackError: () => void;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  queue: [],
  currentIndex: 0,
  currentTrackId: null,
  isPlaying: false,
  isBuffering: false,
  positionMs: 0,
  durationMs: 0,
  repeatMode: 'off',
  shuffleEnabled: false,
  sleepTimerSeconds: 0,
  outputDevice: 'headphones',
  nowPlayingOpen: false,
  playbackError: null,

  playTracks: (tracks, startIndex = 0) => {
    if (!tracks.length) return;
    const safeIdx = Math.max(0, Math.min(tracks.length - 1, startIndex));
    const target = tracks[safeIdx];
    finalizeOutgoingSession(true);
    clearPendingSeek();
    setPendingTrack(target.id);
    resetSession(target.id, target.durationMs);

    set({
      queue: tracks,
      currentIndex: safeIdx,
      currentTrackId: target.id,
      durationMs: target.durationMs,
      positionMs: 0,
      isPlaying: true,
    });
    // Let tap animation & mini-player update paint before sending the queue to ExoPlayer
    requestAnimationFrame(() => {
      setTimeout(() => {
        if (get().currentTrackId === target.id && get().queue === tracks) {
          ResonanceAudio.setQueueAndPlay(tracks.map(toPayload), safeIdx, 0);
        }
      }, 0);
    });
  },

  playShuffled: (tracks) => {
    if (!tracks.length) return;
    const copy = [...tracks];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    set({ shuffleEnabled: true });
    get().playTracks(copy, 0);
    ResonanceAudio.setShuffleEnabled(false); // already shuffled in order for clean queue display
  },

  playNext: (track) => {
    const q = get().queue;
    if (!q.length) {
      get().playTracks([track], 0);
      return;
    }
    const insertIdx = Math.min(get().currentIndex + 1, q.length);
    const nextQ = [...q.slice(0, insertIdx), track, ...q.slice(insertIdx)];
    set({ queue: nextQ });
    ResonanceAudio.addToQueueNext(toPayload(track));
  },

  addToQueueEnd: (track) => {
    const q = get().queue;
    if (!q.length) {
      get().playTracks([track], 0);
      return;
    }
    set({ queue: [...q, track] });
    ResonanceAudio.addToQueueEnd(toPayload(track));
  },

  removeFromQueue: (index) => {
    const state = get();
    const q = state.queue;
    if (index < 0 || index >= q.length) return;
    const nextQ = q.filter((_, i) => i !== index);
    if (nextQ.length === 0) {
      set({ queue: [], currentIndex: 0, currentTrackId: null, isPlaying: false, positionMs: 0, durationMs: 0 });
      return;
    }
    let nextIdx = state.currentIndex;
    if (index < state.currentIndex) {
      nextIdx = state.currentIndex - 1;
    } else if (index === state.currentIndex) {
      nextIdx = Math.min(index, nextQ.length - 1);
      const target = nextQ[nextIdx];
      clearPendingSeek();
      setPendingTrack(target.id);
      resetSession(target.id, target.durationMs);
      set({ queue: nextQ, currentIndex: nextIdx, currentTrackId: target.id, durationMs: target.durationMs, positionMs: 0 });
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (get().currentTrackId === target.id) {
            ResonanceAudio.setQueueAndPlay(nextQ.map(toPayload), nextIdx, 0);
          }
        }, 0);
      });
      return;
    }
    set({ queue: nextQ, currentIndex: nextIdx });
    setTimeout(() => ResonanceAudio.setQueueAndPlay(nextQ.map(toPayload), nextIdx, state.positionMs), 0);
  },

  removeTrackIdsFromQueue: (trackIds) => {
    if (!trackIds.length) return;
    const idSet = new Set(trackIds);
    const state = get();
    const q = state.queue;
    if (!q.some((t) => idSet.has(t.id))) return;
    const currTrackId = state.currentTrackId;
    const nextQ = q.filter((t) => !idSet.has(t.id));
    if (nextQ.length === 0) {
      clearPendingSeek();
      clearPendingTrack();
      set({ queue: [], currentIndex: 0, currentTrackId: null, isPlaying: false, positionMs: 0, durationMs: 0 });
      ResonanceAudio.stopAndClear();
      return;
    }
    const removedCurrent = currTrackId !== null && idSet.has(currTrackId);
    if (removedCurrent) {
      const nextIdx = Math.min(state.currentIndex, nextQ.length - 1);
      const target = nextQ[nextIdx];
      clearPendingSeek();
      setPendingTrack(target.id);
      resetSession(target.id, target.durationMs);
      set({ queue: nextQ, currentIndex: nextIdx, currentTrackId: target.id, durationMs: target.durationMs, positionMs: 0 });
      ResonanceAudio.setQueueAndPlay(nextQ.map(toPayload), nextIdx, 0);
      return;
    }
    const nextIdx = Math.max(0, nextQ.findIndex((t) => t.id === currTrackId));
    set({ queue: nextQ, currentIndex: nextIdx });
    ResonanceAudio.updateQueue(nextQ.map(toPayload));
  },

  moveQueueItem: (fromIndex, toIndex) => {
    const state = get();
    const q = state.queue;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      fromIndex >= q.length ||
      toIndex < 0 ||
      toIndex >= q.length
    ) {
      return;
    }
    const nextQ = [...q];
    const [moved] = nextQ.splice(fromIndex, 1);
    nextQ.splice(toIndex, 0, moved);
    let nextIdx = state.currentIndex;
    if (state.currentIndex === fromIndex) {
      nextIdx = toIndex;
    } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
      nextIdx = state.currentIndex - 1;
    } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
      nextIdx = state.currentIndex + 1;
    }
    set({ queue: nextQ, currentIndex: nextIdx });
    setTimeout(() => ResonanceAudio.setQueueAndPlay(nextQ.map(toPayload), nextIdx, state.positionMs), 0);
  },

  togglePlayPause: () => {
    const state = get();
    const nextPlaying = !state.isPlaying;
    sessionLastTickMs = Date.now();
    if (nextPlaying && state.queue.length > 0) {
      const snap = ResonanceAudio.getPlaybackState();
      if (snap.queueLength === 0 || !snap.currentTrackId) {
        const safeIdx = Math.max(0, Math.min(state.currentIndex, state.queue.length - 1));
        appLog.info('Player', `Restoring dropped queue at idx=${safeIdx} pos=${state.positionMs}ms`);
        set({ isPlaying: true });
        ResonanceAudio.setQueueAndPlay(state.queue.map(toPayload), safeIdx, state.positionMs);
        return;
      }
    }
    set({ isPlaying: nextPlaying });
    ResonanceAudio.togglePlayPause();
  },

  seekTo: (positionMs) => {
    const dur = get().durationMs;
    const clamped = Math.round(Math.max(0, Math.min(dur > 0 ? dur : positionMs, positionMs)));
    pendingSeekTargetMs = clamped;
    pendingSeekUntilMs = Date.now() + 2800;
    set({ positionMs: clamped });
    ResonanceAudio.seekTo(clamped);
  },

  skipToNext: () => {
    finalizeOutgoingSession(true);
    clearPendingSeek();
    clearPendingTrack();
    ResonanceAudio.skipToNext();
  },

  skipToPrevious: () => {
    if (get().positionMs > 3000) {
      get().seekTo(0);
    } else {
      finalizeOutgoingSession(true);
      clearPendingSeek();
      clearPendingTrack();
      ResonanceAudio.skipToPrevious();
    }
  },

  skipToQueueIndex: (index) => {
    const q = get().queue;
    if (index < 0 || index >= q.length) return;
    finalizeOutgoingSession(true);
    clearPendingSeek();
    setPendingTrack(q[index].id);
    resetSession(q[index].id, q[index].durationMs);
    set({ currentIndex: index, currentTrackId: q[index].id, positionMs: 0, durationMs: q[index].durationMs });
    ResonanceAudio.skipToIndex(index);
  },

  cycleRepeatMode: () => {
    const curr = get().repeatMode;
    const next: RepeatMode = curr === 'off' ? 'all' : curr === 'all' ? 'one' : 'off';
    set({ repeatMode: next });
    ResonanceAudio.setRepeatMode(next);
  },

  toggleShuffle: () => {
    const next = !get().shuffleEnabled;
    set({ shuffleEnabled: next });
    ResonanceAudio.setShuffleEnabled(next);
  },

  setSleepTimer: (minutes) => {
    set({ sleepTimerSeconds: minutes > 0 ? minutes * 60 : 0 });
    ResonanceAudio.setSleepTimer(minutes);
  },

  setNowPlayingOpen: (open) => set({ nowPlayingOpen: open }),

  handleNativeSnapshot: (snapshot) => {
    const now = Date.now();
    // Ignore stale snapshots emitted by the previous track while a new track switch is in flight
    if (pendingTrackId !== null) {
      if (snapshot.currentTrackId === pendingTrackId) {
        clearPendingTrack();
      } else if (now < pendingTrackUntilMs) {
        return;
      } else {
        clearPendingTrack();
      }
    }

    const prevPlaying = get().isPlaying;
    const activeId = snapshot.currentTrackId ?? get().currentTrackId;

    if (prevPlaying && snapshot.isPlaying && activeId && activeId === sessionTrackId) {
      const delta = Math.max(0, Math.min(2500, now - sessionLastTickMs));
      sessionListenMs += delta;
      const threshold = Math.min(30_000, Math.max(8_000, sessionTrackDurationMs * 0.5));
      if (!sessionRecordedPlay && sessionListenMs >= threshold) {
        sessionRecordedPlay = true;
        const tid = activeId;
        const listen = sessionListenMs;
        appLog.info('Player', `Recording play for track=${tid} after ${Math.round(listen)}ms`);
        void recordTrackPlay(tid, listen)
          .then(async () => {
            const lib = useLibraryStore.getState();
            const curr = lib.trackMap[tid];
            if (curr) {
              lib.applyTrackStatsLocally(tid, {
                playCount: curr.playCount + 1,
                lastPlayedAt: Date.now(),
                firstPlayedAt: curr.firstPlayedAt ?? Date.now(),
                totalListenMs: curr.totalListenMs + listen,
              });
            }
            await lib.refreshPlaylists();
          })
          .catch((err) => appLog.error('Player', 'recordTrackPlay failed', err));
      }
    }
    sessionLastTickMs = now;

    let nextPositionMs = snapshot.positionMs;
    if (pendingSeekTargetMs !== null && now < pendingSeekUntilMs) {
      if (!snapshot.isBuffering && Math.abs(snapshot.positionMs - pendingSeekTargetMs) <= 1500) {
        clearPendingSeek();
      } else {
        nextPositionMs = pendingSeekTargetMs;
      }
    } else if (pendingSeekTargetMs !== null) {
      clearPendingSeek();
    }

    set({
      isPlaying: snapshot.isPlaying,
      isBuffering: snapshot.isBuffering,
      positionMs: nextPositionMs,
      durationMs: snapshot.durationMs > 0 ? snapshot.durationMs : get().durationMs,
      currentTrackId: activeId,
      currentIndex: snapshot.currentIndex,
      repeatMode: snapshot.repeatMode,
      shuffleEnabled: snapshot.shuffleEnabled,
      sleepTimerSeconds: snapshot.sleepTimerSeconds,
      outputDevice: snapshot.outputDevice ?? get().outputDevice,
    });
  },

  handleTrackTransition: (trackId, index, reason) => {
    if (pendingTrackId !== null) {
      if (trackId === pendingTrackId) {
        clearPendingTrack();
      } else if (Date.now() < pendingTrackUntilMs) {
        return;
      } else {
        clearPendingTrack();
      }
    }
    clearPendingSeek();
    // reason 2 = MEDIA_ITEM_TRANSITION_REASON_SEEK (manual skip)
    if (trackId !== sessionTrackId) {
      finalizeOutgoingSession(reason === 2);
      const track = trackId ? useLibraryStore.getState().trackMap[trackId] : undefined;
      resetSession(trackId, track?.durationMs ?? 0);
    }
    set({
      currentTrackId: trackId,
      currentIndex: index,
      positionMs: 0,
      durationMs: trackId ? useLibraryStore.getState().trackMap[trackId]?.durationMs ?? 0 : 0,
    });
  },

  setOutputDevice: (outputDevice) => set({ outputDevice }),
  setSleepTimerSeconds: (sleepTimerSeconds) => set({ sleepTimerSeconds }),
  handlePlaybackError: (message) => set({ playbackError: message, isPlaying: false, isBuffering: false }),
  clearPlaybackError: () => set({ playbackError: null }),
}));
