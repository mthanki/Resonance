import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Directory } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { Button, Chip, Divider, IconButton, List, Modal, Portal, Snackbar, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResonanceAudio } from '../../../modules/resonance-audio';
import { ENHANCEMENT_PRESETS } from '@/constants/enhancementPresets';
import {
  fetchAvailableModels,
  friendlyModelLabel,
  type AiModelOption,
} from '@/services/aiClient';
import { exportResonanceBackup, importResonanceBackup } from '@/services/backup';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const settings = useSettingsStore((s) => s.settings);
  const toggleEnhance = useSettingsStore((s) => s.toggleEnhanceEnabled);
  const setMinDurationSeconds = useSettingsStore((s) => s.setMinDurationSeconds);
  const setExcludedFolders = useSettingsStore((s) => s.setExcludedFolders);
  const setPauseOnDisconnect = useSettingsStore((s) => s.setPauseOnDisconnect);
  const setShowAudioMetadata = useSettingsStore((s) => s.setShowAudioMetadata);
  const setAiConfig = useSettingsStore((s) => s.setAiConfig);
  const removeSafFolderUri = useSettingsStore((s) => s.removeSafFolderUri);

  const tracks = useLibraryStore((s) => s.tracks);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const scanAllStorage = useLibraryStore((s) => s.scanAllStorage);
  const scanAdditionalSafFolder = useLibraryStore((s) => s.scanAdditionalSafFolder);
  const loadFromDb = useLibraryStore((s) => s.loadFromDb);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const [excludeInput, setExcludeInput] = useState('');
  const [snackMsg, setSnackMsg] = useState('');
  const [logsOpen, setLogsOpen] = useState(false);
  const [logsText, setLogsText] = useState('');

  const [aiExpanded, setAiExpanded] = useState(false);
  const [aiKeyDraft, setAiKeyDraft] = useState(settings.aiApiKey);
  const [aiModelDraft, setAiModelDraft] = useState(settings.aiModel || 'auto');
  const [hideAiKey, setHideAiKey] = useState(true);
  const [aiModels, setAiModels] = useState<AiModelOption[]>([]);
  const [loadingAiModels, setLoadingAiModels] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);

  const aiConfigured = !!settings.aiApiKey.trim();

  const handleToggleAiConfig = () => {
    const next = !aiExpanded;
    setAiExpanded(next);
    if (next) {
      setAiKeyDraft(settings.aiApiKey);
      setAiModelDraft(settings.aiModel || 'auto');
      setAiMsg(null);
      if (aiModels.length === 0 && settings.aiApiKey.trim()) {
        void handleLoadAiModels(settings.aiApiKey.trim());
      }
    }
  };

  const handleLoadAiModels = async (overrideKey?: string) => {
    const trimmedKey = (overrideKey ?? aiKeyDraft).trim();
    if (!trimmedKey) {
      setAiMsg('Paste your Google AI Studio API key first.');
      return;
    }
    setLoadingAiModels(true);
    setAiMsg(null);
    try {
      const list = await fetchAvailableModels(trimmedKey);
      setAiModels(list);
    } catch (e) {
      setAiMsg(e instanceof Error ? e.message : 'Could not load available models.');
    } finally {
      setLoadingAiModels(false);
    }
  };

  const handleSaveAiConfig = async () => {
    const trimmedKey = aiKeyDraft.trim();
    if (!trimmedKey) {
      setAiMsg('Paste your Google AI Studio API key first.');
      return;
    }
    setSavingAi(true);
    setAiMsg(null);
    try {
      const rawModel = aiModelDraft.trim();
      const chosen = /^[a-z0-9][a-z0-9._-]{2,}$/i.test(rawModel) ? rawModel : 'auto';
      const list = await fetchAvailableModels(trimmedKey);
      setAiModels(list);
      setAiModelDraft(chosen);
      await setAiConfig(trimmedKey, chosen);
      setAiExpanded(false);
      setSnackMsg(
        chosen === 'auto'
          ? `AI saved — Auto (${friendlyModelLabel(list[0].id, list[0].displayName)})`
          : `AI saved — ${friendlyModelLabel(chosen)}`
      );
    } catch (e) {
      setAiMsg(e instanceof Error ? e.message : 'Could not verify your API key.');
    } finally {
      setSavingAi(false);
    }
  };

  const handleClearAiKey = async () => {
    setAiKeyDraft('');
    setAiModelDraft('auto');
    setAiModels([]);
    await setAiConfig('', 'auto');
    setAiMsg('API key removed from this device.');
    setSnackMsg('AI API key removed');
  };

  const activePreset = ENHANCEMENT_PRESETS.find((p) => p.id === settings.enhancement.preset);
  const support = ResonanceAudio.getEnhancementSupport();

  const handleAddSafFolder = async () => {
    try {
      const picked = await Directory.pickDirectoryAsync();
      if (!picked?.uri) return;
      const found = await scanAdditionalSafFolder(picked.uri);
      setSnackMsg(`Added custom folder (${found} tracks found)`);
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Folder picker cancelled');
    }
  };

  const handleExport = async () => {
    try {
      await exportResonanceBackup();
      setSnackMsg('Backup exported successfully');
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Export failed');
    }
  };

  const handleImport = async () => {
    try {
      const res = await importResonanceBackup();
      if (!res.cancelled) {
        await loadFromDb();
        setSnackMsg(`Restored ${res.restoredStats} track stats & ${res.restoredPlaylists} playlists`);
      }
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Import failed');
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text variant="headlineSmall" style={styles.title}>
          Settings
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: currentTrackId ? 210 + insets.bottom : Math.max(insets.bottom, 32) }}>
        {/* Audio Enhancement */}
        <List.Subheader style={styles.subheader}>AUDIO ENHANCEMENT</List.Subheader>
        <List.Item
          title="Sound Enhance"
          description={
            settings.enhancement.enabled
              ? `${activePreset?.label ?? 'Balanced'} • ${Math.round(settings.enhancement.intensity * 100)}%`
              : 'Disabled (bit-transparent playback)'
          }
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="tune-variant" color="#38BDF8" />}
          right={() => (
            <Switch
              value={settings.enhancement.enabled}
              onValueChange={toggleEnhance}
              color={Colors.primary}
            />
          )}
          onPress={() => router.push('/sound-fx')}
        />
        <List.Item
          title="Open Sound FX & EQ Tuner"
          description="Full screen: Spatial Stage, Bass, Leveler, Profiles & 10-band EQ"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="equalizer" color="#A78BFA" />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/sound-fx')}
        />
        <Text variant="labelSmall" style={styles.techNote}>
          Engine: {support.supportsDynamicsProcessing ? 'Android DynamicsProcessing (20-band Pre/Post EQ + 4-band MBC + Limiter)' : 'Standard Android Equalizer + LoudnessEnhancer fallback'}.
        </Text>

        <Divider style={styles.divider} />

        {/* Display & Player */}
        <List.Subheader style={styles.subheader}>PLAYER DISPLAY</List.Subheader>
        <List.Item
          title="Show Codec & Bitrate Info"
          description="Display MP3 / FLAC / kbps badge on the Now Playing screen"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="information-variant" color="#FBBF24" />}
          right={() => (
            <Switch
              value={settings.showAudioMetadata}
              onValueChange={(v) => void setShowAudioMetadata(v)}
              color={Colors.primary}
            />
          )}
        />

        <Divider style={styles.divider} />

        {/* Library & Auto-Scan */}
        <List.Subheader style={styles.subheader}>LIBRARY & STORAGE SCAN</List.Subheader>
        <List.Item
          title="Rescan All Storage"
          description={isScanning ? 'Scanning internal storage & SD card…' : `${tracks.length} tracks indexed`}
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="refresh" color="#34D399" />}
          onPress={() => {
            void scanAllStorage().then(() => setSnackMsg('Library scan complete'));
          }}
        />
        <List.Item
          title="Add Hidden (.nomedia) Folder"
          description="Use Android folder picker for music hidden from MediaStore"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="folder-plus-outline" color="#2DD4BF" />}
          onPress={() => void handleAddSafFolder()}
        />
        <List.Item
          title="Find & Remove Duplicates"
          description="Detect duplicate songs and safely delete lower-quality copies"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="content-duplicate" color={Colors.primaryBright} />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/duplicates' as never)}
        />
        <List.Item
          title="Cover & Tag Cleaner"
          description="Batch-fix songs missing artwork or marked Unknown Artist"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="image-search-outline" color="#34D399" />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/tag-cleaner' as never)}
        />
        <List.Item
          title="Resonance Wrapped (Stats)"
          description="Hours listened, top artists, top tracks & format breakdown"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="chart-bar" color="#FBBF24" />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/stats' as never)}
        />
        <List.Item
          title="Smart Playlist Builder"
          description="Build custom mixes from play count, duration & date rules"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="playlist-star" color="#A78BFA" />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/smart-builder' as never)}
        />
        <List.Item
          title="Big Buttons / Drive Mode"
          description="Huge high-contrast playback controls for driving or workouts"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="car-outline" color="#38BDF8" />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/drive' as never)}
        />
        {settings.safFolderUris.length > 0 && (
          <View style={styles.chipSection}>
            {settings.safFolderUris.map((uri) => (
              <Chip
                key={uri}
                compact
                onClose={() => void removeSafFolderUri(uri)}
                style={styles.chip}
                textStyle={styles.chipText}>
                {decodeURIComponent(uri.split('%3A').pop() ?? 'Custom Folder')}
              </Chip>
            ))}
          </View>
        )}

        <View style={styles.sliderSection}>
          <View style={styles.sliderRow}>
            <Text variant="bodyMedium" style={styles.itemTitle}>
              Minimum Track Duration
            </Text>
            <Text variant="labelLarge" style={{ color: Colors.primaryBright }}>
              {settings.minDurationSeconds}s
            </Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={120}
            step={5}
            value={settings.minDurationSeconds}
            minimumTrackTintColor={Colors.primary}
            maximumTrackTintColor={Colors.surfaceHighest}
            thumbTintColor={Colors.primaryBright}
            onSlidingComplete={(v) => void setMinDurationSeconds(v)}
          />
          <Text variant="bodySmall" style={styles.itemDesc}>
            Skips short sound effects and voice notes during auto-scan.
          </Text>
        </View>

        <View style={styles.excludeSection}>
          <Text variant="bodyMedium" style={[styles.itemTitle, { marginBottom: 8 }]}>
            Excluded Folder Keywords
          </Text>
          <View style={styles.chipWrap}>
            {settings.excludedFolders.map((kw) => (
              <Chip
                key={kw}
                compact
                onClose={() => void setExcludedFolders(settings.excludedFolders.filter((x) => x !== kw))}
                style={styles.chip}
                textStyle={styles.chipText}>
                {kw}
              </Chip>
            ))}
          </View>
          <View style={styles.addRow}>
            <TextInput
              mode="outlined"
              dense
              placeholder="e.g. podcasts"
              value={excludeInput}
              onChangeText={setExcludeInput}
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <Button
              mode="contained"
              disabled={!excludeInput.trim()}
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}
              onPress={() => {
                void setExcludedFolders([...settings.excludedFolders, excludeInput.trim().toLowerCase()]);
                setExcludeInput('');
              }}>
              Exclude
            </Button>
          </View>
        </View>

        <Divider style={styles.divider} />

        {/* AI Playlist Assistant */}
        <List.Subheader style={styles.subheader}>AI PLAYLIST ASSISTANT</List.Subheader>
        <List.Item
          title="Open AI Playlist Assistant"
          description={
            aiConfigured
              ? 'Build & edit mixes via chat using your saved key'
              : 'Add your Google AI Studio key below to get started'
          }
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="creation" color={Colors.primaryBright} />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => router.push('/ai-assistant' as never)}
        />
        <List.Item
          title="API Key & Model"
          description={
            aiConfigured
              ? `Key saved • ${friendlyModelLabel(settings.aiModel || 'auto')}`
              : 'Not configured • Tap to add key'
          }
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="key-outline" color="#A78BFA" />}
          right={(p) => (
            <List.Icon
              {...p}
              icon={aiExpanded ? 'chevron-up' : 'chevron-down'}
              color={Colors.textSubtle}
            />
          )}
          onPress={handleToggleAiConfig}
        />
        {aiExpanded && (
          <View style={styles.aiCard}>
            <Text variant="labelSmall" style={styles.aiPrivacyNote}>
              Stays on this device only (never in backups). Only song metadata is sent when you ask — never audio files.
            </Text>
            <TextInput
              mode="outlined"
              dense
              label="Google AI Studio API Key"
              value={aiKeyDraft}
              onChangeText={setAiKeyDraft}
              secureTextEntry={hideAiKey}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.aiInput}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
              right={
                <TextInput.Icon
                  icon={hideAiKey ? 'eye' : 'eye-off'}
                  color={Colors.textMuted}
                  onPress={() => setHideAiKey((v) => !v)}
                />
              }
            />
            <View style={styles.aiModelHeader}>
              <Text variant="labelMedium" style={styles.itemTitle}>
                Model
              </Text>
              <Button
                mode="text"
                compact
                loading={loadingAiModels}
                disabled={loadingAiModels}
                textColor={Colors.textMuted}
                onPress={() => void handleLoadAiModels()}>
                Refresh list
              </Button>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.aiModelChips}>
              <Chip
                compact
                selected={!aiModelDraft || aiModelDraft === 'auto'}
                style={!aiModelDraft || aiModelDraft === 'auto' ? styles.aiChipActive : styles.chip}
                textStyle={styles.chipText}
                onPress={() => setAiModelDraft('auto')}>
                Auto (Recommended)
              </Chip>
              {aiModels.slice(0, 12).map((m) => (
                <Chip
                  key={m.id}
                  compact
                  selected={aiModelDraft === m.id}
                  style={aiModelDraft === m.id ? styles.aiChipActive : styles.chip}
                  textStyle={styles.chipText}
                  onPress={() => setAiModelDraft(m.id)}>
                  {friendlyModelLabel(m.id, m.displayName)}
                </Chip>
              ))}
            </ScrollView>
            {aiMsg && (
              <Text variant="labelSmall" style={styles.aiMsg}>
                {aiMsg}
              </Text>
            )}
            <View style={styles.aiActions}>
              {aiConfigured ? (
                <Button
                  mode="text"
                  compact
                  textColor="#FF7070"
                  onPress={() => void handleClearAiKey()}>
                  Remove Key
                </Button>
              ) : (
                <View />
              )}
              <Button
                mode="contained"
                compact
                loading={savingAi}
                disabled={savingAi}
                buttonColor={Colors.primary}
                textColor={Colors.onPrimary}
                style={styles.aiSaveBtn}
                onPress={() => void handleSaveAiConfig()}>
                Save
              </Button>
            </View>
          </View>
        )}

        <Divider style={styles.divider} />

        {/* Playback */}
        <List.Subheader style={styles.subheader}>PLAYBACK</List.Subheader>
        <List.Item
          title="Pause on Disconnect"
          description="Auto-pause when earphones or Bluetooth unplug"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="headphones-off" color={Colors.textMuted} />}
          right={() => (
            <Switch
              value={settings.pauseOnDisconnect}
              onValueChange={(v) => void setPauseOnDisconnect(v)}
              color={Colors.primary}
            />
          )}
        />

        <Divider style={styles.divider} />

        {/* Backup */}
        <List.Subheader style={styles.subheader}>OFFLINE BACKUP</List.Subheader>
        <List.Item
          title="Export Stats & Playlists (JSON)"
          description="Save play counts, favorites, playlists & EQ settings locally"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="export" color={Colors.textMuted} />}
          onPress={() => void handleExport()}
        />
        <List.Item
          title="Import Backup (JSON)"
          description="Restore stats & playlists from a saved backup file"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="import" color={Colors.textMuted} />}
          onPress={() => void handleImport()}
        />

        <Divider style={styles.divider} />

        {/* Diagnostics & About */}
        <List.Subheader style={styles.subheader}>DIAGNOSTICS & ABOUT</List.Subheader>
        <List.Item
          title="View Debug & Crash Logs"
          description="Persistent native + JS log (catches crashes even after restart)"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="bug-outline" color={Colors.primaryBright} />}
          right={(p) => <List.Icon {...p} icon="chevron-right" color={Colors.textSubtle} />}
          onPress={() => {
            setLogsText(ResonanceAudio.getDebugLogs());
            setLogsOpen(true);
          }}
        />
        <List.Item
          title="Resonance"
          description="v1.0.0 • 100% Offline Android Music Player"
          titleStyle={styles.itemTitle}
          descriptionStyle={styles.itemDesc}
          left={(p) => <List.Icon {...p} icon="information-outline" color={Colors.primaryBright} />}
        />
      </ScrollView>

      <Portal>
        <Modal
          visible={logsOpen}
          onDismiss={() => setLogsOpen(false)}
          contentContainerStyle={styles.logModal}>
          <View style={styles.logHeader}>
            <Text variant="titleMedium" style={styles.itemTitle}>
              Debug & Crash Logs
            </Text>
            <View style={{ flexDirection: 'row' }}>
              <IconButton
                icon="refresh"
                size={20}
                iconColor={Colors.primaryBright}
                onPress={() => setLogsText(ResonanceAudio.getDebugLogs())}
              />
              <IconButton
                icon="delete-outline"
                size={20}
                iconColor={Colors.error}
                onPress={() => {
                  ResonanceAudio.clearDebugLogs();
                  setLogsText('Logs cleared.');
                }}
              />
              <IconButton
                icon="close"
                size={20}
                iconColor={Colors.textMuted}
                onPress={() => setLogsOpen(false)}
              />
            </View>
          </View>
          <ScrollView style={styles.logScroll}>
            <Text selectable style={styles.logText}>
              {logsText || 'No logs recorded yet.'}
            </Text>
          </ScrollView>
        </Modal>
      </Portal>

      <Snackbar
        visible={!!snackMsg}
        onDismiss={() => setSnackMsg('')}
        duration={2800}
        style={styles.snack}>
        {snackMsg}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
  },
  subheader: {
    color: Colors.primaryBright,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  itemTitle: {
    color: Colors.text,
    fontWeight: '600',
  },
  itemDesc: {
    color: Colors.textMuted,
  },
  techNote: {
    color: Colors.textSubtle,
    paddingHorizontal: 18,
    paddingBottom: 8,
    lineHeight: 16,
  },
  divider: {
    backgroundColor: Colors.outlineVariant,
    marginVertical: 8,
  },
  sliderSection: {
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  excludeSection: {
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  chipSection: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 18,
    paddingBottom: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  chip: {
    backgroundColor: Colors.surfaceHigh,
  },
  chipText: {
    color: Colors.text,
    fontSize: 12,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    backgroundColor: Colors.surfaceLow,
  },
  aiCard: {
    marginHorizontal: 18,
    marginTop: 4,
    marginBottom: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: Colors.surfaceLow,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    gap: 8,
  },
  aiPrivacyNote: {
    color: Colors.textMuted,
    lineHeight: 16,
  },
  aiInput: {
    backgroundColor: Colors.surfaceLowest,
    fontSize: 13.5,
  },
  aiModelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  aiModelChips: {
    gap: 6,
    paddingVertical: 2,
  },
  aiChipActive: {
    backgroundColor: Colors.primary,
  },
  aiMsg: {
    color: '#FF9A9A',
  },
  aiActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  aiSaveBtn: {
    borderRadius: 20,
  },
  snack: {
    backgroundColor: Colors.surfaceHighest,
  },
  logModal: {
    backgroundColor: Colors.surface,
    marginHorizontal: 14,
    marginVertical: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    maxHeight: '80%',
    padding: 14,
  },
  logHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  logScroll: {
    backgroundColor: Colors.surfaceLowest,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  logText: {
    color: Colors.textMuted,
    fontFamily: 'monospace',
    fontSize: 11,
    lineHeight: 16,
  },
});
