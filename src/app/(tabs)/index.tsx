import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Dimensions, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { IconButton, Text, TouchableRipple } from 'react-native-paper';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { EmptyLibraryView } from '@/components/EmptyLibraryView';
import { HeaderScanBar } from '@/components/HeaderScanBar';
import { MarqueeText } from '@/components/MarqueeText';
import { PlaylistPickerDialog } from '@/components/PlaylistPickerDialog';
import { ScalePressable } from '@/components/ScalePressable';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';

function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = (seed + 1) * 2654435761;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const { width: SCREEN_W } = Dimensions.get('window');
const PANE_H_PAD = 8;
const GRID_GAP = 3;
const TILE_SIZE = Math.floor((SCREEN_W - PANE_H_PAD * 2 - GRID_GAP * 2) / 3);
const NUM_PANES = 5;
const PER_PANE = 9; // 3x3 tight grid
const MIN_AUTO_SWIPE_SPEED = 180; // px/s floor when user drags slowly halfway
const MAX_AUTO_SWIPE_SPEED = 3200; // px/s ceiling for very fast flicks

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const tracks = useLibraryStore((s) => s.tracks);
  const mostPlayed = useLibraryStore((s) => s.mostPlayed);
  const recentlyPlayed = useLibraryStore((s) => s.recentlyPlayed);
  const smartPlaylists = useLibraryStore((s) => s.smartPlaylists);
  const scanSource = useLibraryStore((s) => s.scanSource);
  const scanAllStorage = useLibraryStore((s) => s.scanAllStorage);
  const isButtonRefreshing = scanSource === 'button';
  const refreshSpin = useSharedValue(0);

  useEffect(() => {
    if (isButtonRefreshing) {
      refreshSpin.set(0);
      refreshSpin.set(
        withRepeat(withTiming(360, { duration: 760, easing: Easing.linear }), -1, false)
      );
    } else {
      cancelAnimation(refreshSpin);
      refreshSpin.set(0);
    }
  }, [isButtonRefreshing, refreshSpin]);

  const refreshIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${refreshSpin.value}deg` }],
  }));

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playTracks = usePlayerStore((s) => s.playTracks);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const pinnedTileIds = useSettingsStore((s) => s.settings.pinnedTileIds);
  const hiddenTileIds = useSettingsStore((s) => s.settings.hiddenTileIds);

  const [activePane, setActivePane] = useState(0);
  const paneTranslateX = useSharedValue(0);
  const dragStartX = useSharedValue(0);
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [refreshSeed, setRefreshSeed] = useState(0);

  // Build swipeable 3x3 panes: Pinned songs always first (never change on refresh),
  // followed by non-hidden suggestions (shuffled on each refresh).
  const panes = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const pinned: Track[] = [];
    const pinnedSet = new Set<string>();
    for (const id of pinnedTileIds) {
      const t = byId.get(id);
      if (t) {
        pinned.push(t);
        pinnedSet.add(id);
      }
    }
    const hiddenSet = new Set(hiddenTileIds);
    const seen = new Set<string>(pinnedSet);
    const basePool: Track[] = [];
    for (const t of [...mostPlayed, ...recentlyPlayed, ...tracks]) {
      if (!seen.has(t.id) && !hiddenSet.has(t.id)) {
        seen.add(t.id);
        basePool.push(t);
      }
    }
    const suggestions = refreshSeed === 0 ? basePool : seededShuffle(basePool, refreshSeed);
    const maxTotal = Math.max(NUM_PANES * PER_PANE, pinned.length + PER_PANE);
    const combined = [...pinned, ...suggestions].slice(0, maxTotal);
    const totalPanes = Math.ceil(combined.length / PER_PANE);
    const result: Track[][] = [];
    for (let i = 0; i < totalPanes; i++) {
      const slice = combined.slice(i * PER_PANE, (i + 1) * PER_PANE);
      if (slice.length > 0) result.push(slice);
    }
    return { result, combined, pinnedSet };
  }, [mostPlayed, recentlyPlayed, tracks, pinnedTileIds, hiddenTileIds, refreshSeed]);

  const paneCount = panes.result.length;

  useEffect(() => {
    if (paneCount > 0 && activePane >= paneCount) {
      const clamped = paneCount - 1;
      setActivePane(clamped);
      paneTranslateX.value = withTiming(-clamped * SCREEN_W, {
        duration: 220,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [paneCount, activePane, paneTranslateX]);

  const jumpToPane = useCallback(
    (idx: number) => {
      const target = Math.max(0, Math.min(paneCount - 1, idx));
      setActivePane(target);
      paneTranslateX.value = withTiming(-target * SCREEN_W, {
        duration: 260,
        easing: Easing.out(Easing.cubic),
      });
    },
    [paneCount, paneTranslateX]
  );

  // 120Hz velocity-matched horizontal pager (both directions + minimum speed floor)
  const panePanGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-16, 16])
        .onStart(() => {
          cancelAnimation(paneTranslateX);
          dragStartX.value = paneTranslateX.value;
        })
        .onUpdate((e) => {
          const maxOffset = -(Math.max(1, paneCount) - 1) * SCREEN_W;
          let next = dragStartX.value + e.translationX;
          if (next > 0) {
            next = next * 0.22;
          } else if (next < maxOffset) {
            next = maxOffset + (next - maxOffset) * 0.22;
          }
          paneTranslateX.value = next;
        })
        .onEnd((e) => {
          const count = Math.max(1, paneCount);
          const startIdx = Math.max(0, Math.min(count - 1, Math.round(-dragStartX.value / SCREEN_W)));
          let nextIdx = startIdx;
          const threshold = SCREEN_W * 0.14;
          if (e.translationX < -threshold || e.velocityX < -350) {
            nextIdx = Math.min(count - 1, startIdx + 1);
          } else if (e.translationX > threshold || e.velocityX > 350) {
            nextIdx = Math.max(0, startIdx - 1);
          }
          const targetX = -nextIdx * SCREEN_W;
          const remainingPx = Math.abs(targetX - paneTranslateX.value);
          // Match release velocity with a minimum floor so slow drags stay slow and fast flicks stay fast
          const releaseSpeed = Math.abs(e.velocityX);
          const matchedSpeed = Math.max(MIN_AUTO_SWIPE_SPEED, Math.min(MAX_AUTO_SWIPE_SPEED, releaseSpeed));
          const duration = remainingPx < 1 ? 0 : Math.max(70, Math.round((remainingPx / matchedSpeed) * 1000));
          paneTranslateX.value = withTiming(targetX, {
            duration,
            easing: Easing.out(Easing.quad),
          });
          runOnJS(setActivePane)(nextIdx);
        }),
    [paneCount, paneTranslateX, dragStartX]
  );

  const paneRowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: paneTranslateX.value }],
  }));

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* YouTube Music-style Minimal Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image
            source={require('@/assets/images/resonance-r-logo.png')}
            style={styles.brandIcon}
            resizeMode="contain"
          />
          <Text variant="titleLarge" style={styles.brandText}>
            Resonance
          </Text>
        </View>
        <View style={styles.headerActions}>
          <IconButton
            icon="shuffle"
            size={22}
            iconColor="#FFFFFF"
            onPress={() => playShuffled(tracks)}
          />
          <Animated.View style={refreshIconStyle}>
            <IconButton
              icon="refresh"
              size={22}
              iconColor={isButtonRefreshing ? Colors.primary : '#FFFFFF'}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                void scanAllStorage({ source: 'button' });
              }}
            />
          </Animated.View>
        </View>
      </View>
      <HeaderScanBar active={isButtonRefreshing} />

      {tracks.length === 0 ? (
        <EmptyLibraryView />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: currentTrackId ? 156 + insets.bottom : 84 + insets.bottom }}
          refreshControl={
            <RefreshControl
              refreshing={scanSource === 'pull'}
              onRefresh={() => void scanAllStorage({ source: 'pull' })}
              tintColor={Colors.primary}
              colors={[Colors.primary]}
              progressBackgroundColor={Colors.surfaceHigh}
            />
          }>
          {/* Section header */}
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Text variant="titleLarge" style={styles.sectionTitle}>
                Quick picks
              </Text>
              <IconButton
                icon="refresh"
                size={18}
                iconColor={Colors.primaryBright}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setRefreshSeed((s) => s + 1);
                }}
                style={styles.quickRefreshBtn}
              />
            </View>
            <Text
              variant="labelMedium"
              style={styles.pillLink}
              onPress={() => router.push('/playlist/smart_most_played')}>
              More
            </Text>
          </View>

          {/* 5 Swipeable Panes of 3x3 Song Grids (velocity-matched auto-swipe with minimum speed floor) */}
          <View style={styles.pagerViewport}>
            <GestureDetector gesture={panePanGesture}>
              <Animated.View style={[styles.pagerRow, { width: SCREEN_W * panes.result.length }, paneRowStyle]}>
                {panes.result.map((paneTracks, paneIdx) => (
                  <View key={`pane_${paneIdx}`} style={styles.pane}>
                    <View style={styles.grid3x3}>
                      {paneTracks.map((t, idx) => {
                        const globalIdx = paneIdx * PER_PANE + idx;
                        const isCurr = t.id === currentTrackId;
                        const isPinned = panes.pinnedSet.has(t.id);
                        return (
                          <ScalePressable
                            key={t.id}
                            activeScale={0.94}
                            android_ripple={{ color: 'rgba(255, 255, 255, 0.2)', foreground: true }}
                            onPress={() => playTracks(panes.combined, globalIdx)}
                            onLongPress={() => {
                              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                              setMenuTrack(t);
                            }}
                            delayLongPress={250}
                            style={styles.tile}>
                            <View style={[styles.tileArtWrap, isCurr && styles.tileArtActive]}>
                              <AlbumArt
                                trackId={t.id}
                                contentUri={t.contentUri}
                                artworkUri={t.artworkUri}
                                size={TILE_SIZE}
                                radius={6}
                                fit="cover"
                              />
                              {isPinned && (
                                <View style={styles.pinBadge} pointerEvents="none">
                                  <MaterialCommunityIcons
                                    name="pin"
                                    size={11}
                                    color="rgba(255, 255, 255, 0.92)"
                                    style={styles.pinIcon}
                                  />
                                </View>
                              )}
                              <LinearGradient
                                colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0.92)']}
                                locations={[0.3, 0.62, 1]}
                                style={styles.tileOverlay}
                                pointerEvents="none">
                                <MarqueeText
                                  text={t.title}
                                  active={paneIdx === activePane}
                                  speedPxPerSec={24}
                                  pauseMs={1500}
                                  style={[styles.tileTitle, isCurr && { color: Colors.primaryBright }]}
                                />
                                <Text numberOfLines={1} style={styles.tileArtist}>
                                  {t.artist}
                                </Text>
                              </LinearGradient>
                            </View>
                          </ScalePressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </Animated.View>
            </GestureDetector>
          </View>

          {/* Pane Indicator Dots */}
          {panes.result.length > 1 && (
            <View style={styles.dotsRow}>
              {panes.result.map((_, idx) => (
                <Pressable key={`dot_${idx}`} hitSlop={8} onPress={() => jumpToPane(idx)}>
                  <View style={[styles.dot, activePane === idx && styles.dotActive]} />
                </Pressable>
              ))}
            </View>
          )}

          {/* Auto Playlists Shelf */}
          <View style={[styles.sectionHeader, { marginTop: 18 }]}>
            <Text variant="titleLarge" style={styles.sectionTitle}>
              Mixes for you
            </Text>
            <Text
              variant="labelMedium"
              style={styles.pillLink}
              onPress={() => router.push('/(tabs)/playlists')}>
              All
            </Text>
          </View>
          <View style={styles.mixGrid}>
            {smartPlaylists.map((pl) => (
              <TouchableRipple
                key={pl.id}
                onPress={() => router.push(`/playlist/${pl.id}`)}
                rippleColor="rgba(255, 255, 255, 0.14)"
                style={styles.mixCard}>
                <View style={styles.mixInner}>
                  <View style={[styles.mixIconBox, { backgroundColor: `${pl.accent}24` }]}>
                    <MaterialCommunityIcons
                      name={pl.icon as keyof typeof MaterialCommunityIcons.glyphMap}
                      size={26}
                      color={pl.accent}
                    />
                  </View>
                  <View style={styles.mixMeta}>
                    <Text variant="titleSmall" numberOfLines={1} style={styles.mixTitle}>
                      {pl.title}
                    </Text>
                    <Text variant="labelSmall" style={styles.mixCount}>
                      {pl.trackCount} songs
                    </Text>
                  </View>
                </View>
              </TouchableRipple>
            ))}
          </View>
        </ScrollView>
      )}

      <TrackOptionsSheet
        track={menuTrack}
        onDismiss={() => setMenuTrack(null)}
        onAddToPlaylist={(t) => setPlaylistTrack(t)}
      />
      <PlaylistPickerDialog
        visible={!!playlistTrack}
        trackId={playlistTrack?.id ?? null}
        trackTitle={playlistTrack?.title ?? ''}
        onDismiss={() => setPlaylistTrack(null)}
      />
    </View>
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
    paddingLeft: 16,
    paddingRight: 6,
    paddingTop: 6,
    paddingBottom: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandIcon: {
    width: 30,
    height: 30,
  },
  brandText: {
    color: '#FFFFFF',
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickRefreshBtn: {
    margin: 0,
    marginLeft: 2,
    width: 28,
    height: 28,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  pillLink: {
    color: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#303030',
  },
  pagerViewport: {
    width: SCREEN_W,
    overflow: 'hidden',
  },
  pagerRow: {
    flexDirection: 'row',
  },
  pane: {
    width: SCREEN_W,
    paddingHorizontal: PANE_H_PAD,
  },
  grid3x3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
  },
  tile: {
    width: TILE_SIZE,
    borderRadius: 6,
  },
  tileArtWrap: {
    width: TILE_SIZE,
    height: TILE_SIZE,
    borderRadius: 6,
    overflow: 'hidden',
    position: 'relative',
  },
  tileOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 6,
    paddingBottom: 5,
    paddingTop: 22,
    justifyContent: 'flex-end',
  },
  tileArtActive: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  pinBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0, 0, 0, 0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  pinIcon: {
    transform: [{ rotate: '45deg' }],
  },
  tileTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 13,
  },
  tileArtist: {
    color: 'rgba(255,255,255,0.74)',
    fontSize: 9.5,
    lineHeight: 12,
    marginTop: 1,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#3A3A3A',
  },
  dotActive: {
    width: 18,
    backgroundColor: '#FFFFFF',
  },
  mixGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 10,
  },
  mixCard: {
    width: '48.4%',
    backgroundColor: '#121212',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#222222',
  },
  mixInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    gap: 10,
  },
  mixIconBox: {
    width: 46,
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mixMeta: {
    flex: 1,
  },
  mixTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  mixCount: {
    color: '#9E9E9E',
    marginTop: 2,
  },
});
