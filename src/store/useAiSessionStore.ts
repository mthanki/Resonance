import { create } from 'zustand';
import { createAiConversation, getAiConversation, saveAiConversation } from '@/db/database';
import {
  AiCancelledError,
  AiTurnError,
  runAiTurn,
  type GeminiContent,
} from '@/services/aiClient';
import type { AiChatMessage } from '@/types/music';
import { useLibraryStore } from './useLibraryStore';

export interface ActiveAiSession {
  status: string;
  controller: AbortController;
}

function parseJsonArray<T>(raw: string | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function loadAiConversationState(playlistId: string): Promise<{
  messages: AiChatMessage[];
  history: GeminiContent[];
  exists: boolean;
}> {
  const row = await getAiConversation(playlistId);
  if (!row) {
    return { messages: [], history: [], exists: false };
  }
  return {
    messages: parseJsonArray<AiChatMessage>(row.messagesJson),
    history: parseJsonArray<GeminiContent>(row.historyJson),
    exists: true,
  };
}

interface AiSessionState {
  activeByPlaylist: Record<string, ActiveAiSession>;
  revisionByPlaylist: Record<string, number>;
  createDraftPlaylistSession: () => Promise<string>;
  startTurn: (params: {
    playlistId: string;
    apiKey: string;
    model: string;
    userText: string;
    isRetry?: boolean;
  }) => Promise<void>;
  cancel: (playlistId: string) => void;
}

export const useAiSessionStore = create<AiSessionState>((set, get) => ({
  activeByPlaylist: {},
  revisionByPlaylist: {},

  createDraftPlaylistSession: async () => {
    const lib = useLibraryStore.getState();
    const timeLabel = new Date().toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    const pl = await lib.createPlaylist(
      `AI Draft • ${timeLabel}`,
      'AI conversation placeholder — tap ⋮ to resume or delete',
      { isAiPlaceholder: true }
    );
    await createAiConversation(pl.id);
    await lib.refreshPlaylists();
    return pl.id;
  },

  startTurn: async ({ playlistId, apiKey, model, userText, isRetry = false }) => {
    const trimmed = userText.trim();
    if (!trimmed || get().activeByPlaylist[playlistId]) return;

    const controller = new AbortController();
    set((s) => ({
      activeByPlaylist: {
        ...s.activeByPlaylist,
        [playlistId]: { status: 'Thinking…', controller },
      },
    }));

    const bumpRevision = () => {
      set((s) => ({
        revisionByPlaylist: {
          ...s.revisionByPlaylist,
          [playlistId]: (s.revisionByPlaylist[playlistId] ?? 0) + 1,
        },
      }));
    };

    const existing = await loadAiConversationState(playlistId);
    const baseMessages = isRetry
      ? existing.messages.filter((m) => !(m.isError && m.retryPrompt === trimmed))
      : [...existing.messages, { id: `u_${Date.now()}`, role: 'user' as const, text: trimmed }];
    let currentHistory = existing.history;

    const savedUser = await saveAiConversation(
      playlistId,
      JSON.stringify(baseMessages),
      JSON.stringify(currentHistory)
    );
    if (!savedUser) {
      set((s) => {
        if (s.activeByPlaylist[playlistId]?.controller !== controller) return s;
        const next = { ...s.activeByPlaylist };
        delete next[playlistId];
        return { activeByPlaylist: next };
      });
      return;
    }
    bumpRevision();

    const playlistMeta = useLibraryStore
      .getState()
      .customPlaylists.find((p) => p.id === playlistId);
    const isPlaceholder = playlistMeta?.isAiPlaceholder === true;

    try {
      const turn = await runAiTurn({
        apiKey,
        model: model || 'auto',
        history: currentHistory,
        userMessage: trimmed,
        signal: controller.signal,
        linkedPlaylistId: playlistId,
        isPlaceholder,
        onToolStatus: (status) => {
          set((s) => {
            if (s.activeByPlaylist[playlistId]?.controller !== controller) return s;
            return {
              activeByPlaylist: {
                ...s.activeByPlaylist,
                [playlistId]: { status, controller },
              },
            };
          });
        },
      });
      currentHistory = turn.history;
      const finalMessages: AiChatMessage[] = [
        ...baseMessages,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: turn.replyText,
          actions: turn.actions,
        },
      ];
      await saveAiConversation(
        playlistId,
        JSON.stringify(finalMessages),
        JSON.stringify(currentHistory)
      );
      await useLibraryStore.getState().refreshPlaylists();
    } catch (e) {
      if (e instanceof AiCancelledError) {
        const cancelledMessages: AiChatMessage[] = [
          ...baseMessages,
          {
            id: `c_${Date.now()}`,
            role: 'assistant',
            text: 'Stopped.',
            isError: true,
            retryPrompt: trimmed,
          },
        ];
        await saveAiConversation(
          playlistId,
          JSON.stringify(cancelledMessages),
          JSON.stringify(currentHistory)
        );
      } else {
        const partialActions = e instanceof AiTurnError ? e.actions : undefined;
        const errMessages: AiChatMessage[] = [
          ...baseMessages,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: e instanceof Error ? e.message : 'Something went wrong.',
            actions: partialActions && partialActions.length > 0 ? partialActions : undefined,
            isError: true,
            retryPrompt: trimmed,
          },
        ];
        await saveAiConversation(
          playlistId,
          JSON.stringify(errMessages),
          JSON.stringify(currentHistory)
        );
      }
      await useLibraryStore.getState().refreshPlaylists();
    } finally {
      set((s) => {
        if (s.activeByPlaylist[playlistId]?.controller !== controller) return s;
        const next = { ...s.activeByPlaylist };
        delete next[playlistId];
        return {
          activeByPlaylist: next,
          revisionByPlaylist: {
            ...s.revisionByPlaylist,
            [playlistId]: (s.revisionByPlaylist[playlistId] ?? 0) + 1,
          },
        };
      });
    }
  },

  cancel: (playlistId) => {
    const active = get().activeByPlaylist[playlistId];
    if (!active) return;
    active.controller.abort();
    set((s) => {
      if (s.activeByPlaylist[playlistId]?.controller !== active.controller) return s;
      const next = { ...s.activeByPlaylist };
      delete next[playlistId];
      return { activeByPlaylist: next };
    });
  },
}));
