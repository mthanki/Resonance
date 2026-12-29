import { create } from 'zustand';
import { ResonanceAudio, type EnhancementConfig } from '../../modules/resonance-audio';
import { DEFAULT_SETTINGS, loadSettings, saveSetting } from '@/db/database';
import type { AppSettings, TrackSortKey } from '@/types/music';

interface SettingsState {
  settings: AppSettings;
  hydrated: boolean;
  enhanceSheetOpen: boolean;
  hydrate: () => Promise<void>;
  updateEnhancement: (patch: Partial<EnhancementConfig>) => void;
  toggleEnhanceEnabled: () => void;
  setCustomBand: (index: number, dbValue: number) => void;
  resetCustomEq: () => void;
  setMinDurationSeconds: (sec: number) => Promise<void>;
  setExcludedFolders: (folders: string[]) => Promise<void>;
  addSafFolderUri: (uri: string) => Promise<void>;
  removeSafFolderUri: (uri: string) => Promise<void>;
  setPauseOnDisconnect: (enabled: boolean) => Promise<void>;
  setShowAudioMetadata: (enabled: boolean) => Promise<void>;
  setSort: (sortKey: TrackSortKey, sortDesc: boolean) => Promise<void>;
  togglePinTile: (trackId: string) => Promise<void>;
  toggleHideTile: (trackId: string) => Promise<void>;
  setAiConfig: (apiKey: string, model: string) => Promise<void>;
  setEnhanceSheetOpen: (open: boolean) => void;
}

let enhancePersistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistEnhancement(cfg: EnhancementConfig) {
  if (enhancePersistTimer) clearTimeout(enhancePersistTimer);
  enhancePersistTimer = setTimeout(() => {
    void saveSetting('enhancement', cfg);
  }, 200);
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  hydrated: false,
  enhanceSheetOpen: false,

  hydrate: async () => {
    const loaded = await loadSettings();
    set({ settings: loaded, hydrated: true });
    ResonanceAudio.setEnhancementConfig(loaded.enhancement);
    ResonanceAudio.setPauseOnDisconnect(loaded.pauseOnDisconnect);
  },

  updateEnhancement: (patch) => {
    const next: EnhancementConfig = { ...get().settings.enhancement, ...patch };
    set((s) => ({ settings: { ...s.settings, enhancement: next } }));
    ResonanceAudio.setEnhancementConfig(next);
    schedulePersistEnhancement(next);
  },

  toggleEnhanceEnabled: () => {
    const curr = get().settings.enhancement.enabled;
    get().updateEnhancement({ enabled: !curr });
  },

  setCustomBand: (index, dbValue) => {
    const curr = get().settings.enhancement;
    const bands = [...curr.customBands10];
    if (index < 0 || index >= 10) return;
    bands[index] = Math.max(-12, Math.min(12, Math.round(dbValue * 2) / 2));
    get().updateEnhancement({ customBands10: bands, preset: 'custom' });
  },

  resetCustomEq: () => {
    get().updateEnhancement({ customBands10: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  },

  setMinDurationSeconds: async (sec) => {
    const safe = Math.max(0, Math.min(300, Math.round(sec)));
    set((s) => ({ settings: { ...s.settings, minDurationSeconds: safe } }));
    await saveSetting('minDurationSeconds', safe);
  },

  setExcludedFolders: async (folders) => {
    const cleaned = folders.map((f) => f.trim()).filter(Boolean);
    set((s) => ({ settings: { ...s.settings, excludedFolders: cleaned } }));
    await saveSetting('excludedFolders', cleaned);
  },

  addSafFolderUri: async (uri) => {
    const curr = get().settings.safFolderUris;
    if (curr.includes(uri)) return;
    const next = [...curr, uri];
    set((s) => ({ settings: { ...s.settings, safFolderUris: next } }));
    await saveSetting('safFolderUris', next);
  },

  removeSafFolderUri: async (uri) => {
    const next = get().settings.safFolderUris.filter((u) => u !== uri);
    set((s) => ({ settings: { ...s.settings, safFolderUris: next } }));
    await saveSetting('safFolderUris', next);
  },

  setPauseOnDisconnect: async (enabled) => {
    set((s) => ({ settings: { ...s.settings, pauseOnDisconnect: enabled } }));
    ResonanceAudio.setPauseOnDisconnect(enabled);
    await saveSetting('pauseOnDisconnect', enabled);
  },

  setShowAudioMetadata: async (enabled) => {
    set((s) => ({ settings: { ...s.settings, showAudioMetadata: enabled } }));
    await saveSetting('showAudioMetadata', enabled);
  },

  setSort: async (sortKey, sortDesc) => {
    set((s) => ({ settings: { ...s.settings, sortKey, sortDesc } }));
    await Promise.all([saveSetting('sortKey', sortKey), saveSetting('sortDesc', sortDesc)]);
  },

  togglePinTile: async (trackId) => {
    const curr = get().settings;
    const isPinned = curr.pinnedTileIds.includes(trackId);
    const pinnedTileIds = isPinned
      ? curr.pinnedTileIds.filter((id) => id !== trackId)
      : [...curr.pinnedTileIds, trackId];
    const hiddenTileIds = isPinned
      ? curr.hiddenTileIds
      : curr.hiddenTileIds.filter((id) => id !== trackId);
    set((s) => ({ settings: { ...s.settings, pinnedTileIds, hiddenTileIds } }));
    await Promise.all([
      saveSetting('pinnedTileIds', pinnedTileIds),
      saveSetting('hiddenTileIds', hiddenTileIds),
    ]);
  },

  toggleHideTile: async (trackId) => {
    const curr = get().settings;
    const isHidden = curr.hiddenTileIds.includes(trackId);
    const hiddenTileIds = isHidden
      ? curr.hiddenTileIds.filter((id) => id !== trackId)
      : [...curr.hiddenTileIds, trackId];
    const pinnedTileIds = isHidden
      ? curr.pinnedTileIds
      : curr.pinnedTileIds.filter((id) => id !== trackId);
    set((s) => ({ settings: { ...s.settings, hiddenTileIds, pinnedTileIds } }));
    await Promise.all([
      saveSetting('hiddenTileIds', hiddenTileIds),
      saveSetting('pinnedTileIds', pinnedTileIds),
    ]);
  },

  setAiConfig: async (aiApiKey, aiModel) => {
    const trimmedKey = aiApiKey.trim();
    const trimmedModel = aiModel.trim();
    set((s) => ({ settings: { ...s.settings, aiApiKey: trimmedKey, aiModel: trimmedModel } }));
    await Promise.all([
      saveSetting('aiApiKey', trimmedKey),
      saveSetting('aiModel', trimmedModel),
    ]);
  },

  setEnhanceSheetOpen: (open) => set({ enhanceSheetOpen: open }),
}));
