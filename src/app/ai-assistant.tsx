import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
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

const STARTER_PROMPTS = [
  '45-min late-night mix of songs I haven\'t played in a month',
  'What are my top artists and listening habits?',
  'Which songs do I skip the most?',
  'Make a workout playlist from my favorites',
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
      // Validate key and cache best models automatically when on Auto
      const chosen = modelDraft.trim() || 'auto';
      const list = await fetchAvailableModels(trimmedKey);
      setModels(list);
      await setAiConfig(trimmedKey, chosen);
      setActiveModelLabel(
        chosen === 'auto' ? friendlyModelLabel(list[0].id, list[0].displayName) : friendlyModelLabel(chosen)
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
      setSetupMsg('Add your API key and select a model first.');
      return;
    }
    if (!isRetry) {
      setInput('');
      const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', text };
      setMessages((prev) => [...prev, userMsg]);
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
            text: 'Request cancelled.',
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
            text: e instanceof Error ? e.message : 'Request failed.',
            actions: partialActions && partialActions.length > 0 ? partialActions : undefined,
            isError: true,
            retryPrompt: text,
          },
        ]);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setBusy(false);
      setToolStatus('');
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Header */}
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <View style={styles.headerCenter}>
          <Text variant="titleMedium" style={styles.headerTitle}>
            AI Playlist Assistant
          </Text>
          <Text variant="labelSmall" numberOfLines={1} style={styles.headerSub}>
            {configured
              ? `Google AI • ${activeModelLabel || friendlyModelLabel(savedModel || 'auto')}`
              : 'Optional • Google AI Studio key'}
          </Text>
        </View>
        {messages.length > 0 && (
          <IconButton icon="chat-plus-outline" iconColor="#FFFFFF" onPress={handleNewChat} />
        )}
        <IconButton
          icon="cog-outline"
          iconColor={showSetup ? Colors.primaryBright : '#FFFFFF'}
          onPress={() => setShowSetup((v) => !v)}
        />
      </View>

      {/* Collapsible API Key & Model Setup */}
      {showSetup && (
        <View style={styles.setupCard}>
          <Text variant="labelSmall" style={styles.privacyNote}>
            Your Google AI Studio key stays on this device only (never included in backups). Only song metadata is sent when you tap Send — never audio files.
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
            style={styles.input}
            outlineColor="#333333"
            activeOutlineColor={Colors.primary}
            textColor="#FFFFFF"
            right={
              <TextInput.Icon
                icon={hideKey ? 'eye' : 'eye-off'}
                color="#AAAAAA"
                onPress={() => setHideKey((v) => !v)}
              />
            }
          />
          <View style={styles.optionalRow}>
            <Button
              mode="text"
              compact
              icon={showModelPicker ? 'chevron-up' : 'tune-variant'}
              loading={loadingModels}
              textColor="#BBBBBB"
              onPress={() => {
                if (!showModelPicker && models.length === 0 && keyDraft.trim()) {
                  void handleLoadModels();
                } else {
                  setShowModelPicker((v) => !v);
                }
              }}>
              {showModelPicker
                ? 'Hide model choice'
                : `Model: ${friendlyModelLabel(modelDraft)} (change)`}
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
              onPress={() => void handleSaveSetup()}>
              Save & Start
            </Button>
          </View>
        </View>
      )}

      {/* Messages */}
      <ScrollView
        ref={scrollRef}
        style={styles.chatScroll}
        contentContainerStyle={styles.chatContent}
        keyboardShouldPersistTaps="handled">
        {messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <MaterialCommunityIcons name="creation" size={34} color={Colors.primary} />
            <Text variant="titleMedium" style={styles.emptyTitle}>
              Build & edit playlists with AI
            </Text>
            <Text variant="bodySmall" style={styles.emptySub}>
              Ask about your listening history, create mixes by mood or length, and send follow-ups to tweak tracks or rename playlists.
            </Text>
            <View style={styles.starters}>
              {STARTER_PROMPTS.map((p) => (
                <TouchableRipple
                  key={p}
                  onPress={() => void handleSend(p)}
                  style={styles.starterCard}>
                  <Text variant="bodySmall" style={styles.starterText}>
                    {p}
                  </Text>
                </TouchableRipple>
              ))}
            </View>
          </View>
        ) : (
          messages.map((m) => (
            <View
              key={m.id}
              style={[
                styles.bubble,
                m.role === 'user' ? styles.userBubble : m.isError ? styles.errBubble : styles.aiBubble,
              ]}>
              <Text
                variant="bodyMedium"
                selectable
                style={m.isError ? styles.errText : styles.bubbleText}>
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
                  textColor="#FFFFFF"
                  style={styles.retryBtn}
                  onPress={() => void handleSend(m.retryPrompt, true)}>
                  Retry
                </Button>
              )}
            </View>
          ))
        )}
        {busy && (
          <View style={styles.thinkingRow}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text variant="labelSmall" style={styles.thinkingText}>
              {toolStatus || 'Working…'}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Composer */}
      <View
        style={[
          styles.composer,
          { paddingBottom: currentTrackId ? 76 + Math.max(insets.bottom, 10) : Math.max(insets.bottom, 10) },
        ]}>
        <TextInput
          mode="outlined"
          dense
          multiline
          maxLength={600}
          placeholder="Ask for a playlist or follow up to edit…"
          placeholderTextColor="#777777"
          value={input}
          onChangeText={setInput}
          style={styles.composerInput}
          outlineColor="#2A2A2A"
          activeOutlineColor={Colors.primary}
          textColor="#FFFFFF"
          onSubmitEditing={() => void handleSend()}
        />
        {busy ? (
          <IconButton
            icon="stop"
            mode="contained"
            containerColor="#3F1D24"
            iconColor="#FF8A8A"
            onPress={handleCancel}
            style={styles.sendBtn}
          />
        ) : (
          <IconButton
            icon="send"
            mode="contained"
            containerColor={input.trim() ? Colors.primary : '#222222'}
            iconColor="#FFFFFF"
            disabled={!input.trim()}
            onPress={() => void handleSend()}
            style={styles.sendBtn}
          />
        )}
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
    paddingHorizontal: 4,
    paddingBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#1E1E1E',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  headerSub: {
    color: '#9E9E9E',
  },
  setupCard: {
    marginHorizontal: 14,
    marginTop: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#121212',
    borderWidth: 1,
    borderColor: '#262626',
    gap: 8,
  },
  privacyNote: {
    color: '#A0A0A0',
    lineHeight: 16,
  },
  input: {
    backgroundColor: '#1A1A1A',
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
    backgroundColor: '#1F1F1F',
  },
  chipActive: {
    backgroundColor: Colors.primary,
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 11.5,
  },
  setupMsg: {
    color: '#93C5FD',
  },
  setupActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    padding: 14,
    gap: 10,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 8,
    gap: 8,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  emptySub: {
    color: '#9E9E9E',
    textAlign: 'center',
    lineHeight: 19,
  },
  starters: {
    width: '100%',
    gap: 8,
    marginTop: 10,
  },
  starterCard: {
    backgroundColor: '#141414',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#242424',
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  starterText: {
    color: '#E5E5E5',
  },
  bubble: {
    maxWidth: '88%',
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderRadius: 16,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#2A0A12',
    borderWidth: 1,
    borderColor: '#5C1124',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#141414',
    borderWidth: 1,
    borderColor: '#242424',
  },
  errBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#2A1215',
    borderWidth: 1,
    borderColor: '#7F1D1D',
  },
  bubbleText: {
    color: '#FFFFFF',
    lineHeight: 20,
  },
  errText: {
    color: '#FCA5A5',
    lineHeight: 19,
  },
  actionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  actionChip: {
    backgroundColor: '#202020',
  },
  actionChipText: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 8,
    borderColor: '#7F1D1D',
    borderRadius: 10,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  thinkingText: {
    color: '#A0A0A0',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#1E1E1E',
    backgroundColor: '#000000',
  },
  composerInput: {
    flex: 1,
    backgroundColor: '#141414',
    maxHeight: 110,
    fontSize: 14,
  },
  sendBtn: {
    margin: 0,
    marginBottom: 2,
  },
});
