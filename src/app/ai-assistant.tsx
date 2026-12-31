import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Button,
  Chip,
  IconButton,
  Text,
  TouchableRipple,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadAiConversationState, useAiSessionStore } from '@/store/useAiSessionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';
import type { AiChatMessage } from '@/types/music';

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

function renderInlineMarkdown(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <Text key={`${keyPrefix}_b${partIdx++}`} style={styles.mdBold}>
          {token.slice(2, -2)}
        </Text>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <Text key={`${keyPrefix}_i${partIdx++}`} style={styles.mdItalic}>
          {token.slice(1, -1)}
        </Text>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <Text key={`${keyPrefix}_c${partIdx++}`} style={styles.mdCode}>
          {token.slice(1, -1)}
        </Text>
      );
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

function FormattedAiText({ text, isError }: { text: string; isError?: boolean }) {
  if (isError) {
    return (
      <Text selectable style={styles.errText}>
        {text}
      </Text>
    );
  }
  const lines = text.split('\n');
  return (
    <View style={styles.mdWrap}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          return <View key={`sp_${idx}`} style={styles.mdSpacer} />;
        }
        const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
          return (
            <Text key={`h_${idx}`} selectable style={styles.mdHeading}>
              {renderInlineMarkdown(headingMatch[1], `h${idx}`)}
            </Text>
          );
        }
        const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <View key={`bl_${idx}`} style={styles.mdListRow}>
              <Text style={styles.mdBullet}>•</Text>
              <Text selectable style={styles.mdListText}>
                {renderInlineMarkdown(bulletMatch[1], `bl${idx}`)}
              </Text>
            </View>
          );
        }
        const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <View key={`nm_${idx}`} style={styles.mdListRow}>
              <Text style={styles.mdNum}>{numMatch[1]}.</Text>
              <Text selectable style={styles.mdListText}>
                {renderInlineMarkdown(numMatch[2], `nm${idx}`)}
              </Text>
            </View>
          );
        }
        return (
          <Text key={`p_${idx}`} selectable style={styles.aiText}>
            {renderInlineMarkdown(line, `p${idx}`)}
          </Text>
        );
      })}
    </View>
  );
}

export default function AiAssistantScreen() {
  const { playlistId: paramPlaylistId } = useLocalSearchParams<{ playlistId?: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const initDraftRef = useRef(false);
  const pendingSeqRef = useRef(0);

  const savedKey = useSettingsStore((s) => s.settings.aiApiKey);
  const savedModel = useSettingsStore((s) => s.settings.aiModel);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const customPlaylists = useLibraryStore((s) => s.customPlaylists);

  const normalizedParamId =
    typeof paramPlaylistId === 'string' && paramPlaylistId.trim() ? paramPlaylistId.trim() : null;

  const [sessionOverride, setSessionOverride] = useState<{
    forParam: string | null;
    playlistId: string;
  } | null>(null);
  const [loadedChat, setLoadedChat] = useState<{
    playlistId: string;
    messages: AiChatMessage[];
    missing: boolean;
  } | null>(null);
  const [creatingManualDraft, setCreatingManualDraft] = useState(false);
  const [input, setInput] = useState('');
  const [androidKbInset, setAndroidKbInset] = useState(0);

  const configured = !!savedKey.trim();

  const activePlaylistId =
    sessionOverride && sessionOverride.forParam === normalizedParamId
      ? sessionOverride.playlistId
      : normalizedParamId;

  const messages =
    activePlaylistId && loadedChat?.playlistId === activePlaylistId ? loadedChat.messages : [];
  const missingPlaylist =
    !!activePlaylistId && loadedChat?.playlistId === activePlaylistId && loadedChat.missing;
  const loadingChat = !!activePlaylistId && loadedChat?.playlistId !== activePlaylistId;
  const creatingDraft = creatingManualDraft || (!normalizedParamId && !activePlaylistId && configured);

  const activeSession = useAiSessionStore((s) =>
    activePlaylistId ? s.activeByPlaylist[activePlaylistId] : undefined
  );
  const revision = useAiSessionStore((s) =>
    activePlaylistId ? (s.revisionByPlaylist[activePlaylistId] ?? 0) : 0
  );
  const createDraftPlaylistSession = useAiSessionStore((s) => s.createDraftPlaylistSession);
  const startTurn = useAiSessionStore((s) => s.startTurn);
  const cancelTurn = useAiSessionStore((s) => s.cancel);

  const busy = !!activeSession;
  const toolStatus = activeSession?.status ?? '';
  const linkedPlaylist = activePlaylistId
    ? customPlaylists.find((p) => p.id === activePlaylistId)
    : undefined;

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      const kbTop = e.endCoordinates.screenY;
      const fallbackHeight = e.endCoordinates.height;
      if (rootRef.current) {
        rootRef.current.measureInWindow((_x, y, _w, h) => {
          const rootBottom = y + h;
          const overlap = Math.max(0, rootBottom - kbTop);
          setAndroidKbInset(overlap > 0 ? overlap : 0);
        });
      } else {
        setAndroidKbInset(fallbackHeight);
      }
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setAndroidKbInset(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Immediately create a placeholder playlist when starting a brand-new AI conversation
  useEffect(() => {
    if (normalizedParamId || activePlaylistId || !configured || initDraftRef.current) return;
    initDraftRef.current = true;
    let alive = true;
    void createDraftPlaylistSession().then((newId) => {
      if (alive) {
        setSessionOverride({ forParam: normalizedParamId, playlistId: newId });
        setLoadedChat({ playlistId: newId, messages: [], missing: false });
      }
    });
    return () => {
      alive = false;
    };
  }, [normalizedParamId, activePlaylistId, configured, createDraftPlaylistSession]);

  // Load saved messages whenever activePlaylistId or background session revision updates
  useEffect(() => {
    if (!activePlaylistId) return;
    let alive = true;
    void loadAiConversationState(activePlaylistId).then((state) => {
      if (!alive) return;
      const plExists = useLibraryStore
        .getState()
        .customPlaylists.some((p) => p.id === activePlaylistId);
      setLoadedChat({
        playlistId: activePlaylistId,
        messages: !state.exists && !plExists ? [] : state.messages,
        missing: !state.exists && !plExists,
      });
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
    });
    return () => {
      alive = false;
    };
  }, [activePlaylistId, revision]);

  const handleNewChat = async () => {
    if (!configured || creatingDraft) return;
    setCreatingManualDraft(true);
    setInput('');
    try {
      const newId = await createDraftPlaylistSession();
      initDraftRef.current = true;
      setSessionOverride({ forParam: normalizedParamId, playlistId: newId });
      setLoadedChat({ playlistId: newId, messages: [], missing: false });
    } finally {
      setCreatingManualDraft(false);
    }
  };

  const handleCancel = () => {
    if (activePlaylistId) cancelTurn(activePlaylistId);
  };

  const handleSend = async (promptOverride?: string, isRetry = false) => {
    const text = (promptOverride ?? input).trim();
    if (!text || busy || creatingDraft) return;
    if (!configured) {
      router.push('/settings' as never);
      return;
    }
    let targetId = activePlaylistId;
    if (!targetId || missingPlaylist) {
      setCreatingManualDraft(true);
      try {
        targetId = await createDraftPlaylistSession();
        initDraftRef.current = true;
        setSessionOverride({ forParam: normalizedParamId, playlistId: targetId });
      } finally {
        setCreatingManualDraft(false);
      }
    }
    const baseMsgs = loadedChat?.playlistId === targetId ? loadedChat.messages : [];
    if (!isRetry) {
      pendingSeqRef.current += 1;
      setInput('');
      setLoadedChat({
        playlistId: targetId,
        messages: [...baseMsgs, { id: `pending_${pendingSeqRef.current}`, role: 'user', text }],
        missing: false,
      });
    } else {
      setLoadedChat({
        playlistId: targetId,
        messages: baseMsgs.filter((m) => !(m.isError && m.retryPrompt === text)),
        missing: false,
      });
    }
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
    void startTurn({
      playlistId: targetId,
      apiKey: savedKey,
      model: savedModel || 'auto',
      userText: text,
      isRetry,
    });
  };

  const canSend = input.trim().length > 0 && !busy && !creatingDraft;
  const canStartNewChat =
    configured && !creatingDraft && (messages.length > 0 || (linkedPlaylist && !linkedPlaylist.isAiPlaceholder));

  return (
    <View ref={rootRef} collapsable={false} style={styles.root}>
      <KeyboardAvoidingView
        style={[
          styles.flex,
          { paddingTop: insets.top, paddingBottom: Platform.OS === 'android' ? androidKbInset : 0 },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Minimal Gemini-style Top Bar */}
      <View style={styles.header}>
        <IconButton icon="arrow-left" size={24} iconColor="#E8EAED" onPress={() => router.back()} />
        <Pressable
          disabled={!linkedPlaylist}
          onPress={() => {
            if (linkedPlaylist) router.push(`/playlist/${linkedPlaylist.id}` as never);
          }}
          style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Resonance AI</Text>
          {linkedPlaylist && (
            <Text numberOfLines={1} style={styles.headerSub}>
              {linkedPlaylist.name}
            </Text>
          )}
        </Pressable>
        {canStartNewChat ? (
          <IconButton
            icon="square-edit-outline"
            size={22}
            iconColor="#E8EAED"
            onPress={() => void handleNewChat()}
          />
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {/* Main Chat Canvas (true Gemini mobile editorial style) */}
      <ScrollView
        ref={scrollRef}
        style={styles.chatScroll}
        contentContainerStyle={[
          styles.chatContent,
          messages.length === 0 && styles.emptyScrollContent,
        ]}
        onContentSizeChange={() => {
          if (messages.length > 0 || busy) {
            scrollRef.current?.scrollToEnd({ animated: true });
          }
        }}
        keyboardShouldPersistTaps="handled">
        {loadingChat && messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <ActivityIndicator size={24} color={Colors.primaryBright} />
            <Text style={styles.greetingSub}>Loading conversation…</Text>
          </View>
        ) : missingPlaylist && messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <MaterialCommunityIcons name="playlist-remove" size={32} color={Colors.textMuted} />
            <Text style={styles.greetingTitle}>Playlist removed</Text>
            <Text style={styles.greetingSub}>
              This playlist was deleted. Send a prompt or start a new chat to create a new draft.
            </Text>
            <Button
              mode="contained"
              icon="square-edit-outline"
              buttonColor={Colors.primary}
              textColor="#FFFFFF"
              style={styles.openSettingsBtn}
              onPress={() => void handleNewChat()}>
              New Conversation
            </Button>
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <MaterialCommunityIcons name="shimmer" size={32} color={Colors.primaryBright} />
            <Text style={styles.greetingTitle}>
              {configured ? 'Hi, what should we play?' : 'Set up Resonance AI'}
            </Text>
            <Text style={styles.greetingSub}>
              {configured
                ? linkedPlaylist?.isAiPlaceholder
                  ? `Draft saved as "${linkedPlaylist.name}" — delete anytime in Playlists`
                  : 'Build playlists, explore stats, or ask about your library'
                : 'Add your Google AI Studio API key in Settings to start'}
            </Text>
            {configured ? (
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
            ) : (
              <Button
                mode="contained"
                icon="cog-outline"
                buttonColor={Colors.primary}
                textColor="#FFFFFF"
                style={styles.openSettingsBtn}
                onPress={() => router.push('/settings' as never)}>
                Open Settings
              </Button>
            )}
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
                  <FormattedAiText text={m.text} isError={m.isError} />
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
          {
            paddingBottom:
              androidKbInset > 0
                ? 10
                : currentTrackId
                  ? 76 + Math.max(insets.bottom, 12)
                  : Math.max(insets.bottom, 14),
          },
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  headerSub: {
    color: '#9AA0A6',
    fontSize: 12,
    marginTop: 1,
  },
  headerSpacer: {
    width: 48,
  },
  openSettingsBtn: {
    borderRadius: 22,
    marginTop: 4,
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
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
  mdWrap: {
    gap: 4,
  },
  mdSpacer: {
    height: 6,
  },
  mdHeading: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '700',
    lineHeight: 24,
    marginTop: 6,
  },
  mdListRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 2,
  },
  mdBullet: {
    color: Colors.primaryBright,
    fontSize: 15.5,
    lineHeight: 23,
    width: 12,
  },
  mdNum: {
    color: '#B0B3B8',
    fontSize: 15,
    lineHeight: 23,
    minWidth: 20,
    fontWeight: '600',
  },
  mdListText: {
    flex: 1,
    color: '#E8EAED',
    fontSize: 15.5,
    lineHeight: 23,
  },
  mdBold: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  mdItalic: {
    fontStyle: 'italic',
    color: '#F1F3F4',
  },
  mdCode: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13.5,
    color: '#FCA5A5',
    backgroundColor: '#1E1F22',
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
