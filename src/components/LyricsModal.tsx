import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ActivityIndicator, Button, IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCachedLyrics, saveCachedLyrics } from '@/db/database';
import { fetchLyricsOnline, parseLrc, type SyncedLyricLine } from '@/services/lyricsLookup';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';

interface Props {
  visible: boolean;
  track: Track | null;
  positionMs: number;
  accent?: string;
  onSeek: (ms: number) => void;
  onDismiss: () => void;
}

export function LyricsModal({
  visible,
  track,
  positionMs,
  accent = '#FFFFFF',
  onSeek,
  onDismiss,
}: Props) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lineYRef = useRef<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [plain, setPlain] = useState('');
  const [synced, setSynced] = useState<SyncedLyricLine[]>([]);
  const [source, setSource] = useState<'cache' | 'lrclib' | 'local' | 'none'>('none');

  const loadLyrics = async (forceRefresh = false) => {
    if (!track) return;
    setLoading(true);
    lineYRef.current = {};
    try {
      if (!forceRefresh) {
        const cached = await getCachedLyrics(track.id);
        if (cached && (cached.plainLyrics || cached.syncedJson !== '[]')) {
          setPlain(cached.plainLyrics);
          try {
            setSynced(JSON.parse(cached.syncedJson) as SyncedLyricLine[]);
          } catch {
            setSynced([]);
          }
          setSource('cache');
          setLoading(false);
          return;
        }
      }
      const res = await fetchLyricsOnline(track.title, track.artist, track.album, track.durationMs);
      if (res && (res.plainLyrics || res.syncedLines.length > 0)) {
        setPlain(res.plainLyrics);
        setSynced(res.syncedLines);
        setSource('lrclib');
        await saveCachedLyrics(track.id, res.plainLyrics, JSON.stringify(res.syncedLines));
      } else {
        setPlain('');
        setSynced([]);
        setSource('none');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleImportLrc = async () => {
    if (!track) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const content = await new File(picked.assets[0].uri).text();
      const parsed = parseLrc(content);
      if (parsed.length > 0) {
        setSynced(parsed);
        setPlain(parsed.map((x) => x.text).join('\n'));
        setSource('local');
        await saveCachedLyrics(track.id, parsed.map((x) => x.text).join('\n'), JSON.stringify(parsed));
      } else if (content.trim()) {
        setSynced([]);
        setPlain(content.trim());
        setSource('local');
        await saveCachedLyrics(track.id, content.trim(), '[]');
      }
    } catch {
      // Ignore cancel/read error
    }
  };

  useEffect(() => {
    if (!visible || !track?.id) return;
    void loadLyrics(false);
  }, [visible, track?.id]);

  const activeLineIdx = useMemo(() => {
    if (synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < synced.length; i++) {
      if (synced[i].timeMs <= positionMs + 300) idx = i;
      else break;
    }
    return idx;
  }, [synced, positionMs]);

  // Auto-scroll active synced line smoothly toward the center
  useEffect(() => {
    if (!visible || activeLineIdx < 0) return;
    const y = lineYRef.current[activeLineIdx];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 180), animated: true });
    }
  }, [activeLineIdx, visible]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onDismiss}>
      <View style={[styles.root, { paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.topBar}>
          <IconButton icon="chevron-down" size={28} iconColor="#FFFFFF" onPress={onDismiss} />
          <View style={styles.topMeta}>
            <Text variant="titleMedium" numberOfLines={1} style={styles.title}>
              {track?.title ?? 'Lyrics'}
            </Text>
            <Text variant="labelSmall" numberOfLines={1} style={styles.sub}>
              {track?.artist ?? ''}
              {source === 'lrclib'
                ? ' • LRCLIB'
                : source === 'local'
                ? ' • Imported .lrc'
                : source === 'cache'
                ? ' • Saved offline'
                : ''}
            </Text>
          </View>
          <IconButton
            icon="file-upload-outline"
            size={22}
            iconColor="#FFFFFF"
            onPress={() => void handleImportLrc()}
          />
          <IconButton
            icon="refresh"
            size={22}
            iconColor="#AAAAAA"
            onPress={() => void loadLyrics(true)}
          />
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={accent} size="large" />
            <Text variant="bodySmall" style={styles.muted}>
              Fetching synced lyrics via LRCLIB (free)…
            </Text>
          </View>
        ) : synced.length > 0 ? (
          <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
            {synced.map((line, idx) => {
              const isActive = idx === activeLineIdx;
              const isPast = idx < activeLineIdx;
              return (
                <Text
                  key={`${line.timeMs}_${idx}`}
                  onLayout={(e) => {
                    lineYRef.current[idx] = e.nativeEvent.layout.y;
                  }}
                  onPress={() => onSeek(line.timeMs)}
                  style={[
                    styles.lyricLine,
                    isActive && { color: accent, fontSize: 23, fontWeight: '900', opacity: 1 },
                    isPast && { opacity: 0.42 },
                  ]}>
                  {line.text || '♪'}
                </Text>
              );
            })}
          </ScrollView>
        ) : plain ? (
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={styles.plainText}>{plain}</Text>
          </ScrollView>
        ) : (
          <View style={styles.center}>
            <Text variant="titleMedium" style={{ color: '#FFFFFF', fontWeight: '700' }}>
              No lyrics found
            </Text>
            <Text variant="bodySmall" style={[styles.muted, { textAlign: 'center', marginTop: 6 }]}>
              Tap the upload icon above to import a local .lrc file, or search online.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <Button
                mode="contained"
                icon="file-upload-outline"
                buttonColor="#FFFFFF"
                textColor="#000000"
                onPress={() => void handleImportLrc()}>
                Import .lrc
              </Button>
              <Button
                mode="outlined"
                icon="magnify"
                textColor="#FFFFFF"
                style={{ borderColor: '#444444' }}
                onPress={() =>
                  void Linking.openURL(
                    `https://www.google.com/search?q=${encodeURIComponent(`${track?.title ?? ''} ${track?.artist ?? ''} lyrics`)}`
                  )
                }>
                Search
              </Button>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#222222',
  },
  topMeta: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sub: {
    color: '#9E9E9E',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  muted: {
    color: '#8E8E8E',
    marginTop: 10,
  },
  content: {
    paddingHorizontal: 22,
    paddingVertical: 24,
    gap: 16,
  },
  lyricLine: {
    color: '#FFFFFF',
    fontSize: 18,
    lineHeight: 27,
    fontWeight: '600',
    opacity: 0.72,
  },
  plainText: {
    color: '#E5E5E5',
    fontSize: 17,
    lineHeight: 28,
  },
});
