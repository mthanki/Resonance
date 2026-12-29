import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Button,
  Chip,
  IconButton,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AiCancelledError,
  AiTurnError,
  fetchAvailableModels,
  friendlyModelLabel,
  runAiTurn,
  type AiModelOption,
  type GeminiContent,
} from '@/services/aiClient';
import type { AiActionBadge } from '@/services/aiTools';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AiActionBadge[];
  isError?: boolean;
  retryPrompt?: string;
}

const SUGGESTIONS: Array<{ icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; prompt: string }> = [
  {
    icon: 'weather-night',
    label: '45-min late-night mix',
    prompt: 'Make a 45-minute late-night playlist of songs I haven\'t played in a month',
  },
  {
    icon: 'chart-line',
    label: 'Top artists & stats',
    prompt: 'What are my top artists and listening habits?',
  },
  {
    icon: 'skip-next-outline',
    label: 'Most skipped songs',
    prompt: 'Which songs do I skip the most?',
  },
  {
    icon: 'heart-outline',
    label: 'Favorites workout mix',
    prompt: 'Make an energetic workout playlist from my favorites',
  },
];

export default function AiAssistantScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const abortRef = useRef<AbortController | null>(null);

  const savedKey = useSettingsStore((s) => s.settings.aiApiKey);
  const savedModel = useSettingsStore((s) => s.settings.aiModel);
  const setAiConfig = useSettingsStore((s) => s.setAiConfig);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const [showSetup, setShowSetup] = useState(!savedKey);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [keyDraft, setKeyDraft] = useState(savedKey);
  const [modelDraft, setModelDraft] = useState(savedModel || 'auto');
  const [hideKey, setHideKey] = useState(true);
  const [models, setModels] = useState<AiModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<GeminiContent[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [toolStatus, setToolStatus] = useState('');
  const [activeModelLabel, setActiveModelLabel] = useState('');

  const configured = !!savedKey.trim();
  const subtitleLabel = configured
    ? activeModelLabel || friendlyModelLabel(savedModel || 'auto')
    : 'Setup key';

  const handleLoadModels = async () => {
    const trimmedKey = keyDraft.trim();
    if (!trimmedKey) {
      setSetupMsg('Paste your Google AI Studio key first.');
      return;
    }
    setLoadingModels(true);
    setSetupMsg(null);
    try {
      const list = await fetchAvailableModels(trimmedKey);
      setModels(list);
      setShowModelPicker(true);
    } catch (e) {
      setSetupMsg(e instanceof Error ? e.message : 'Could not check available models.');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveSetup = async () => {
    const trimmedKey = keyDraft.trim();
    if (!trimmedKey) {
      setSetupMsg('Paste your Google AI Studio API key first.');
      return;
    }
    setSavingSetup(true);
    setSetupMsg(null);
    try {
      const rawModel = modelDraft.trim();
      const chosen = /^[a-z0-9][a-z0-9._-]{2,}$/i.test(rawModel) ? rawModel : 'auto';
      const list = await fetchAvailableModels(trimmedKey);
      setModels(list);
      await setAiConfig(trimmedKey, chosen);
      setActiveModelLabel(
        chosen === 'auto'
          ? friendlyModelLabel(list[0].id, list[0].displayName)
          : friendlyModelLabel(chosen)
      );
      setShowSetup(false);
      setShowModelPicker(false);
    } catch (e) {
      setSetupMsg(e instanceof Error ? e.message : 'Could not verify your API key.');
    } finally {
      setSavingSetup(false);
    }
  };

  const handleClearKey = async () => {
    setKeyDraft('');
    setModelDraft('auto');
    setModels([]);
    setActiveModelLabel('');
    setShowModelPicker(false);
    await setAiConfig('', 'auto');
    setSetupMsg('API key removed from this device.');
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setMessages([]);
    setHistory([]);
    setToolStatus('');
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleSend = async (promptOverride?: string, isRetry = false) => {
    const text = (promptOverride ?? input).trim();
    if (!text || busy) return;
    if (!configured) {
      setShowSetup(true);
      setSetupMsg('Paste your Google AI Studio API key first.');
      return;
    }
    if (!isRetry) {
      setInput('');
      setMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text }]);
    } else {
      setMessages((prev) => prev.filter((m) => !(m.isError && m.retryPrompt === text)));
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setToolStatus('Thinking…');
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);

    try {
      const turn = await runAiTurn({
        apiKey: savedKey,
        model: savedModel || 'auto',
        history,
        userMessage: text,
        signal: controller.signal,
        onToolStatus: (s) => setToolStatus(s),
      });
      if (turn.usedModel) {
        setActiveModelLabel(friendlyModelLabel(turn.usedModel));
      }
      setHistory(turn.history);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: turn.replyText,
          actions: turn.actions,
        },
      ]);
    } catch (e) {
      if (e instanceof AiCancelledError) {
        setMessages((prev) => [
          ...prev,
          {
            id: `c_${Date.now()}`,
            role: 'assistant',
            text: 'Stopped.',
            isError: true,
            retryPrompt: text,
          },
        ]);
      } else {
        const partialActions = e instanceof AiTurnError ? e.actions : undefined;
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: e instanceof Error ? e.message : 'Something went wrong.',
            actions: partialActions && partialActions.length > 0 ? partialActions : undefined,
            isError: true,
            retryPrompt: text,
          },
        ]);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      setToolStatus('');
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  };

  const canSend = input.trim().length > 0 && !busy;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Minimal Gemini-style Top Bar */}
      <View style={styles.header}>
        <IconButton icon="arrow-left" size={24} iconColor="#E8EAED" onPress={() => router.back()} />
        <Pressable
          onPress={() => setShowSetup((v) => !v)}
          style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Resonance</Text>
          <View style={styles.modelPill}>
            <Text numberOfLines={1} style={styles.modelPillText}>
              {subtitleLabel}
            </Text>
            <MaterialCommunityIcons
              name={showSetup ? 'chevron-up' : 'chevron-down'}
              size={14}
              color="#9AA0A6"
            />
          </View>
        </Pressable>
        {messages.length > 0 ? (
          <IconButton
            icon="square-edit-outline"
            size={22}
            iconColor="#E8EAED"
            onPress={handleNewChat}
          />
        ) : (
          <IconButton
            icon="tune-variant"
            size={22}
            iconColor={showSetup ? Colors.primaryBright : '#E8EAED'}
            onPress={() => setShowSetup((v) => !v)}
          />
        )}
      </View>

      {/* Collapsible API Key Setup (API key only; models auto-discovered) */}
      {showSetup && (
        <View style={styles.setupCard}>
          <Text variant="labelSmall" style={styles.privacyNote}>
            Paste your Google AI Studio key once. Stays on this device only (never in backups), and only song metadata is sent when you ask — never audio files.
          </Text>
          <TextInput
            mode="outlined"
            dense
            label="Google AI Studio API Key"
            value={keyDraft}
            onChangeText={setKeyDraft}
            secureTextEntry={hideKey}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.keyInput}
            outlineColor="#2F3033"
            activeOutlineColor={Colors.primary}
            textColor="#FFFFFF"
            right={
              <TextInput.Icon
                icon={hideKey ? 'eye' : 'eye-off'}
                color="#9AA0A6"
                onPress={() => setHideKey((v) => !v)}
              />
            }
          />
          <View style={styles.optionalRow}>
            <Button
              mode="text"
              compact
              icon={showModelPicker ? 'chevron-up' : 'auto-fix'}
              loading={loadingModels}
              textColor="#B0B3B8"
              onPress={() => {
                if (!showModelPicker && models.length === 0 && keyDraft.trim()) {
                  void handleLoadModels();
                } else {
                  setShowModelPicker((v) => !v);
                }
              }}>
              {showModelPicker
                ? 'Hide model choice'
                : `Model: ${friendlyModelLabel(modelDraft)} (optional)`}
            </Button>
          </View>
          {showModelPicker && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.modelChips}>
              <Chip
                compact
                selected={!modelDraft || modelDraft === 'auto'}
                style={!modelDraft || modelDraft === 'auto' ? styles.chipActive : styles.chip}
                textStyle={styles.chipText}
                onPress={() => setModelDraft('auto')}>
                Auto (Recommended)
              </Chip>
              {models.slice(0, 10).map((m) => (
                <Chip
                  key={m.id}
                  compact
                  selected={modelDraft === m.id}
                  style={modelDraft === m.id ? styles.chipActive : styles.chip}
                  textStyle={styles.chipText}
                  onPress={() => setModelDraft(m.id)}>
                  {friendlyModelLabel(m.id, m.displayName)}
                </Chip>
              ))}
            </ScrollView>
          )}
          {setupMsg && (
            <Text variant="labelSmall" style={styles.setupMsg}>
              {setupMsg}
            </Text>
          )}
          <View style={styles.setupActions}>
            {savedKey ? (
              <Button mode="text" compact textColor="#FF7070" onPress={() => void handleClearKey()}>
                Remove Key
              </Button>
            ) : (
              <View />
            )}
            <Button
              mode="contained"
              compact
              loading={savingSetup}
              disabled={savingSetup}
              buttonColor={Colors.primary}
              textColor="#FFFFFF"
              style={styles.saveBtn}
              onPress={() => void handleSaveSetup()}>
              Save & Start
            </Button>
          </View>
        </View>
      )}

      {/* Main Chat Canvas (true Gemini mobile editorial style) */}
      <ScrollView
        ref={scrollRef}
        style={styles.chatScroll}
        contentContainerStyle={[
          styles.chatContent,
          messages.length === 0 && styles.emptyScrollContent,
        ]}
        keyboardShouldPersistTaps="handled">
        {messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <MaterialCommunityIcons name="shimmer" size={32} color={Colors.primaryBright} />
            <Text style={styles.greetingTitle}>Hi, what should we play?</Text>
            <Text style={styles.greetingSub}>
              Build playlists, explore stats, or ask about your library
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.suggestionRow}>
              {SUGGESTIONS.map((s) => (
                <TouchableRipple
                  key={s.label}
                  borderless
                  onPress={() => void handleSend(s.prompt)}
                  style={styles.suggestionPill}>
                  <View style={styles.suggestionInner}>
                    <MaterialCommunityIcons name={s.icon} size={16} color={Colors.primaryBright} />
                    <Text style={styles.suggestionText}>{s.label}</Text>
                  </View>
                </TouchableRipple>
              ))}
            </ScrollView>
          </View>
        ) : (
          messages.map((m) =>
            m.role === 'user' ? (
              <View key={m.id} style={styles.userBubble}>
                <Text selectable style={styles.userText}>
                  {m.text}
                </Text>
              </View>
            ) : (
              <View key={m.id} style={styles.aiBlock}>
                <View style={styles.aiIconCol}>
                  <MaterialCommunityIcons
                    name={m.isError ? 'alert-circle-outline' : 'shimmer'}
                    size={19}
                    color={m.isError ? '#FF7070' : Colors.primaryBright}
                  />
                </View>
                <View style={styles.aiBody}>
                  <Text selectable style={m.isError ? styles.errText : styles.aiText}>
                    {m.text}
                  </Text>
                  {m.actions && m.actions.length > 0 && (
                    <View style={styles.actionChips}>
                      {m.actions.map((act, idx) => (
                        <Chip
                          key={`${m.id}_${idx}`}
                          compact
                          icon={act.type === 'playing' ? 'play-circle-outline' : 'playlist-music'}
                          style={styles.actionChip}
                          textStyle={styles.actionChipText}
                          onPress={() => {
                            if (act.playlistId && act.type !== 'playlist_deleted') {
                              router.push(`/playlist/${act.playlistId}` as never);
                            } else if (act.type === 'playing') {
                              usePlayerStore.getState().setNowPlayingOpen(true);
                            }
                          }}>
                          {act.label}
                        </Chip>
                      ))}
                    </View>
                  )}
                  {m.isError && m.retryPrompt && !busy && (
                    <Button
                      compact
                      mode="outlined"
                      icon="refresh"
                      textColor="#E8EAED"
                      style={styles.retryBtn}
                      onPress={() => void handleSend(m.retryPrompt, true)}>
                      Retry
                    </Button>
                  )}
                </View>
              </View>
            )
          )
        )}

        {busy && (
          <View style={styles.aiBlock}>
            <View style={styles.aiIconCol}>
              <ActivityIndicator size={16} color={Colors.primaryBright} />
            </View>
            <Text style={styles.thinkingText}>{toolStatus || 'Thinking…'}</Text>
          </View>
        )}
      </ScrollView>

      {/* Gemini-style Floating Pill Composer */}
      <View
        style={[
          styles.composerOuter,
          { paddingBottom: currentTrackId ? 76 + Math.max(insets.bottom, 12) : Math.max(insets.bottom, 14) },
        ]}>
        <View style={styles.composerPill}>
          <RNTextInput
            multiline
            maxLength={600}
            placeholder="Ask Resonance AI"
            placeholderTextColor="#8A8E93"
            value={input}
            onChangeText={setInput}
            style={styles.composerInput}
            underlineColorAndroid="transparent"
            selectionColor={Colors.primaryBright}
          />
          {busy ? (
            <Pressable onPress={handleCancel} style={[styles.circleBtn, styles.stopBtn]}>
              <MaterialCommunityIcons name="stop" size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <Pressable
              disabled={!canSend}
              onPress={() => void handleSend()}
              style={[styles.circleBtn, canSend ? styles.sendActiveBtn : styles.sendIdleBtn]}>
              <MaterialCommunityIcons
                name="arrow-up"
                size={20}
                color={canSend ? '#000000' : '#5F6368'}
              />
            </Pressable>
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  headerCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  modelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 1,
  },
  modelPillText: {
    color: '#9AA0A6',
    fontSize: 11.5,
    maxWidth: 180,
  },
  setupCard: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
    padding: 14,
    borderRadius: 20,
    backgroundColor: '#131416',
    borderWidth: 1,
    borderColor: '#242629',
    gap: 8,
  },
  privacyNote: {
    color: '#9AA0A6',
    lineHeight: 16,
  },
  keyInput: {
    backgroundColor: '#1B1C1E',
    fontSize: 13.5,
  },
  optionalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -2,
  },
  modelChips: {
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    backgroundColor: '#222326',
    borderRadius: 18,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderRadius: 18,
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 11.5,
  },
  setupMsg: {
    color: '#FF9A9A',
  },
  setupActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  saveBtn: {
    borderRadius: 20,
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 20,
  },
  emptyScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 10,
  },
  greetingTitle: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  greetingSub: {
    color: '#9AA0A6',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 14,
  },
  suggestionRow: {
    gap: 8,
    paddingHorizontal: 4,
  },
  suggestionPill: {
    backgroundColor: '#16171A',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#26282B',
    overflow: 'hidden',
  },
  suggestionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  suggestionText: {
    color: '#E8EAED',
    fontSize: 13.5,
    fontWeight: '500',
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    backgroundColor: '#23171A',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderBottomRightRadius: 6,
  },
  userText: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 21,
  },
  aiBlock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingRight: 8,
  },
  aiIconCol: {
    paddingTop: 2,
    width: 22,
    alignItems: 'center',
  },
  aiBody: {
    flex: 1,
  },
  aiText: {
    color: '#E8EAED',
    fontSize: 15.5,
    lineHeight: 23,
  },
  errText: {
    color: '#FCA5A5',
    fontSize: 14.5,
    lineHeight: 21,
  },
  actionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  actionChip: {
    backgroundColor: '#1A1B1E',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2D2F33',
  },
  actionChipText: {
    color: '#FFFFFF',
    fontSize: 12.5,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 10,
    borderColor: '#4A2328',
    borderRadius: 20,
  },
  thinkingText: {
    color: '#9AA0A6',
    fontSize: 14,
    paddingTop: 1,
  },
  composerOuter: {
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: '#000000',
  },
  composerPill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#17181B',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#2A2C30',
    paddingLeft: 18,
    paddingRight: 8,
    paddingVertical: 6,
    gap: 8,
    minHeight: 52,
  },
  composerInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15.5,
    maxHeight: 120,
    paddingVertical: 8,
    lineHeight: 21,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  sendActiveBtn: {
    backgroundColor: '#FFFFFF',
  },
  sendIdleBtn: {
    backgroundColor: '#24262A',
  },
  stopBtn: {
    backgroundColor: Colors.primary,
  },
});
