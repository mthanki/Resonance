import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ActivityIndicator, Text } from 'react-native-paper';
import { getCachedLyrics, saveCachedLyrics } from '@/db/database';
import { fetchLyricsOnline, type SyncedLyricLine } from '@/services/lyricsLookup';
import type { Track } from '@/types/music';

interface Props {
  visible: boolean;
  track: Track | null;
  positionMs: number;
  size: number;
  accent?: string;
  onClose: () => void;
  onOpenFullLyrics?: () => void;
}

export function ArtLyricsOverlay({
  visible,
  track,
  positionMs,
  size,
  accent = '#FFFFFF',
  onClose,
  onOpenFullLyrics,
}: Props) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lineYRef = useRef<Record<number, number>>({});
  const loadedTrackIdRef = useRef<string | null>(null);
  const userScrollingRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [loading, setLoading] = useState(false);
  const [plain, setPlain] = useState('');
  const [synced, setSynced] = useState<SyncedLyricLine[]>([]);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearResumeTimer();
  }, [clearResumeTimer]);

  const loadLyrics = useCallback(async (t: Track) => {
    setLoading(true);
    lineYRef.current = {};
    try {
      const cached = await getCachedLyrics(t.id);
      if (cached && (cached.plainLyrics || cached.syncedJson !== '[]')) {
        setPlain(cached.plainLyrics);
        try {
          setSynced(JSON.parse(cached.syncedJson) as SyncedLyricLine[]);
        } catch {
          setSynced([]);
        }
        loadedTrackIdRef.current = t.id;
        return;
      }
      const res = await fetchLyricsOnline(t.title, t.artist, t.album, t.durationMs);
      if (res && (res.plainLyrics || res.syncedLines.length > 0)) {
        setPlain(res.plainLyrics);
        setSynced(res.syncedLines);
        await saveCachedLyrics(t.id, res.plainLyrics, JSON.stringify(res.syncedLines));
      } else {
        setPlain('');
        setSynced([]);
      }
      loadedTrackIdRef.current = t.id;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible || !track) return;
    if (loadedTrackIdRef.current === track.id) return;
    void loadLyrics(track);
  }, [visible, track, loadLyrics]);

  const activeLineIdx = useMemo(() => {
    if (synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < synced.length; i++) {
      if (synced[i].timeMs <= positionMs + 300) idx = i;
      else break;
    }
    return idx;
  }, [synced, positionMs]);

  // Auto-scroll smoothly toward the center unless the user is manually scrolling
  useEffect(() => {
    if (!visible || activeLineIdx < 0 || userScrollingRef.current) return;
    const y = lineYRef.current[activeLineIdx];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - size * 0.38), animated: true });
    }
  }, [activeLineIdx, visible, size]);

  const handleScrollBeginDrag = () => {
    userScrollingRef.current = true;
    clearResumeTimer();
  };

  const scheduleAutoScrollResume = () => {
    clearResumeTimer();
    resumeTimerRef.current = setTimeout(() => {
      userScrollingRef.current = false;
    }, 3500);
  };

  return (
    <View style={styles.overlay} pointerEvents={visible ? 'auto' : 'none'}>
      {/* Subtle header bar inside the square artwork frame */}
      <Pressable onPress={onClose} style={styles.header}>
        <Text variant="labelSmall" style={[styles.badge, { color: accent }]}>
          LYRICS • TAP TO SHOW ART
        </Text>
        <View style={styles.headerRight}>
          <View style={styles.modeDots}>
            <View style={styles.modeDot} />
            <View style={styles.modeDot} />
            <View style={[styles.modeDot, styles.modeDotActive]} />
          </View>
          {onOpenFullLyrics && (
            <Pressable
              hitSlop={10}
              onPress={(e) => {
                e.stopPropagation();
                onOpenFullLyrics();
              }}
              style={styles.expandBtn}>
              <MaterialCommunityIcons name="arrow-expand" size={16} color="rgba(255,255,255,0.8)" />
            </Pressable>
          )}
        </View>
      </Pressable>

      {loading ? (
        <Pressable onPress={onClose} style={styles.center}>
          <ActivityIndicator color={accent} size="small" />
          <Text variant="labelSmall" style={styles.muted}>
            Loading lyrics…
          </Text>
        </Pressable>
      ) : synced.length > 0 ? (
        <ScrollView
          ref={scrollRef}
          style={styles.scrollFlex}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScrollEndDrag={scheduleAutoScrollResume}
          onMomentumScrollEnd={scheduleAutoScrollResume}
          contentContainerStyle={styles.scrollContent}>
          <Pressable
            onPress={onClose}
            style={[styles.linesWrap, { paddingVertical: size * 0.22, paddingHorizontal: 18 }]}>
            {synced.map((line, idx) => {
              const isActive = idx === activeLineIdx;
              const isPast = idx < activeLineIdx;
              return (
                <Text
                  key={`${line.timeMs}_${idx}`}
                  onLayout={(e) => {
                    lineYRef.current[idx] = e.nativeEvent.layout.y;
                  }}
                  style={[
                    styles.lyricLine,
                    isActive && { color: accent, fontSize: 18.5, lineHeight: 24, fontWeight: '900', opacity: 1 },
                    isPast && { opacity: 0.4 },
                  ]}>
                  {line.text || '♪'}
                </Text>
              );
            })}
          </Pressable>
        </ScrollView>
      ) : plain ? (
        <ScrollView
          style={styles.scrollFlex}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}>
          <Pressable onPress={onClose} style={[styles.plainWrap, { paddingHorizontal: 18, paddingVertical: 20 }]}>
            <Text style={styles.plainText}>{plain}</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <Pressable onPress={onClose} style={styles.center}>
          <MaterialCommunityIcons name="script-text-outline" size={28} color="rgba(255,255,255,0.55)" />
          <Text variant="bodySmall" style={styles.muted}>
            No lyrics found
          </Text>
          <Text variant="labelSmall" style={styles.hint}>
            Tap to return to album art
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    borderRadius: 14,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
  },
  badge: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    opacity: 0.88,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modeDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  modeDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.32)',
  },
  modeDotActive: {
    width: 12,
    backgroundColor: '#FFFFFF',
  },
  expandBtn: {
    padding: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 6,
  },
  muted: {
    color: 'rgba(255,255,255,0.72)',
    textAlign: 'center',
  },
  hint: {
    color: 'rgba(255,255,255,0.48)',
    marginTop: 2,
  },
  scrollFlex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  linesWrap: {
    flexGrow: 1,
    width: '100%',
    justifyContent: 'center',
    gap: 12,
  },
  plainWrap: {
    flexGrow: 1,
    width: '100%',
    justifyContent: 'center',
  },
  lyricLine: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    opacity: 0.68,
    textAlign: 'center',
  },
  plainText: {
    color: '#F2F2F2',
    fontSize: 14.5,
    lineHeight: 23,
    textAlign: 'center',
    paddingVertical: 12,
  },
});
