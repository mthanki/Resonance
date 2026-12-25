import React, { useEffect, useState } from 'react';
import { BackHandler, Dimensions, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Chip, IconButton, Surface, Text, TouchableRipple } from 'react-native-paper';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from './AlbumArt';
import { PlaylistPickerDialog } from './PlaylistPickerDialog';
import { SleepTimerDialog } from './SleepTimerDialog';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';
import { formatDuration, formatSleepTimer } from '@/utils/format';

const { height: SCREEN_H, width: SCREEN_W } = Dimensions.get('window');
const ART_SIZE = Math.min(SCREEN_W - 48, 340);

export function NowPlayingModal() {
  const insets = useSafeAreaInsets();
  const visible = usePlayerStore((s) => s.nowPlayingOpen);
  const setOpen = usePlayerStore((s) => s.setNowPlayingOpen);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffleEnabled = usePlayerStore((s) => s.shuffleEnabled);
  const sleepTimerSeconds = usePlayerStore((s) => s.sleepTimerSeconds);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const skipToNext = usePlayerStore((s) => s.skipToNext);
  const skipToPrevious = usePlayerStore((s) => s.skipToPrevious);
  const skipToQueueIndex = usePlayerStore((s) => s.skipToQueueIndex);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const track = useLibraryStore((s) => (currentTrackId ? s.trackMap[currentTrackId] : undefined));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const showAudioMetadata = useSettingsStore((s) => s.settings.showAudioMetadata);

  const [rendered, setRendered] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [seekPreview, setSeekPreview] = useState(0);
  const [showQueue, setShowQueue] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);

  const translateY = useSharedValue(SCREEN_H);

  const finishClose = () => {
    setRendered(false);
    setShowQueue(false);
    setOpen(false);
  };

  const animateClose = () => {
    translateY.value = withTiming(
      SCREEN_H,
      { duration: 260, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(finishClose)();
      }
    );
  };

  useEffect(() => {
    if (visible && track) {
      setRendered(true);
      translateY.value = withSpring(0, { damping: 24, stiffness: 220, mass: 0.9 });
    } else if (rendered) {
      animateClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, !!track]);

  useEffect(() => {
    if (!rendered) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      animateClose();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered]);

  const panGesture = Gesture.Pan()
    .activeOffsetY(10)
    .failOffsetX([-20, 20])
    .onUpdate((e) => {
      if (e.translationY > 0) {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY > SCREEN_H * 0.18 || e.velocityY > 650) {
        translateY.value = withTiming(
          SCREEN_H,
          { duration: 240, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(finishClose)();
          }
        );
      } else {
        translateY.value = withSpring(0, { damping: 24, stiffness: 240, mass: 0.9 });
      }
    });

  const sheetStyle = useAnimatedStyle(() => {
    const borderRadius = interpolate(translateY.value, [0, 80], [0, 28], 'clamp');
    const scale = interpolate(translateY.value, [0, SCREEN_H * 0.6], [1, 0.95], 'clamp');
    return {
      transform: [{ translateY: translateY.value }, { scale }],
      borderTopLeftRadius: borderRadius,
      borderTopRightRadius: borderRadius,
    };
  });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.value, [0, SCREEN_H * 0.7], [1, 0], 'clamp'),
  }));

  if (!rendered || !track) return null;

  const sliderVal = seeking ? seekPreview : positionMs;
  const maxDur = Math.max(1, durationMs || track.durationMs);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.backdrop, backdropStyle]} />

      <Animated.View style={[styles.sheet, sheetStyle]}>
        <LinearGradient
          colors={[Colors.gradientTop, Colors.gradientMid, Colors.background, Colors.background]}
          locations={[0, 0.28, 0.65, 1]}
          style={[styles.root, { paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 16) }]}>
          {/* Drag-to-minimize Handle + Top Bar */}
          <GestureDetector gesture={panGesture}>
            <View>
              <View style={styles.handleBarWrap}>
                <View style={styles.handleBar} />
              </View>
              <View style={styles.topBar}>
                <IconButton
                  icon="chevron-down"
                  size={28}
                  iconColor={Colors.text}
                  onPress={animateClose}
                />
                <View style={styles.topCenter}>
                  <Text variant="labelSmall" style={styles.topLabel}>
                    {showQueue ? `UP NEXT • ${queue.length} TRACKS` : 'NOW PLAYING'}
                  </Text>
                  <Text variant="labelMedium" numberOfLines={1} style={styles.topSub}>
                    {track.album}
                  </Text>
                </View>
                <IconButton
                  icon={showQueue ? 'album' : 'playlist-music'}
                  size={24}
                  iconColor={showQueue ? Colors.primaryBright : Colors.textMuted}
                  onPress={() => setShowQueue((q) => !q)}
                />
              </View>
            </View>
          </GestureDetector>

          {showQueue ? (
            <ScrollView style={styles.queueList} contentContainerStyle={styles.queueContent}>
              {queue.map((item, idx) => {
                const isCurr = idx === currentIndex;
                return (
                  <TouchableRipple
                    key={`${item.id}_${idx}`}
                    onPress={() => skipToQueueIndex(idx)}
                    style={[styles.queueRow, isCurr && styles.queueRowActive]}>
                    <View style={styles.queueRowInner}>
                      <AlbumArt
                        trackId={item.id}
                        contentUri={item.contentUri}
                        artworkUri={item.artworkUri}
                        size={42}
                        radius={8}
                        fit="contain"
                      />
                      <View style={styles.queueMeta}>
                        <Text
                          variant="bodyMedium"
                          numberOfLines={1}
                          style={[styles.queueTitle, isCurr && { color: Colors.primaryBright, fontWeight: '700' }]}>
                          {item.title}
                        </Text>
                        <Text variant="bodySmall" numberOfLines={1} style={styles.queueArtist}>
                          {item.artist}
                        </Text>
                      </View>
                      <Text variant="labelSmall" style={styles.queueDur}>
                        {formatDuration(item.durationMs)}
                      </Text>
                    </View>
                  </TouchableRipple>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.content}>
              {/* Uncropped Album Art (swipe down here also minimizes!) */}
              <GestureDetector gesture={panGesture}>
                <View style={styles.artContainer}>
                  <Surface style={styles.artFrame} elevation={5}>
                    <AlbumArt
                      trackId={track.id}
                      contentUri={track.contentUri}
                      artworkUri={track.artworkUri}
                      size={ART_SIZE}
                      radius={20}
                      iconSize={84}
                      fit="contain"
                    />
                  </Surface>
                </View>
              </GestureDetector>

              {/* Title + Favorite */}
              <View style={styles.titleRow}>
                <View style={styles.titleMeta}>
                  <Text variant="headlineSmall" numberOfLines={1} style={styles.title}>
                    {track.title}
                  </Text>
                  <Text variant="bodyLarge" numberOfLines={1} style={styles.artist}>
                    {track.artist}
                  </Text>
                </View>
                <IconButton
                  icon={track.isFavorite ? 'heart' : 'heart-outline'}
                  size={26}
                  iconColor={track.isFavorite ? Colors.primary : Colors.textMuted}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    void toggleFavorite(track.id);
                  }}
                />
              </View>

              {/* Optional Codec/Bitrate Metadata (Settings → Show Codec & Bitrate Info) */}
              {showAudioMetadata && (
                <View style={styles.badgeRow}>
                  <Chip compact mode="outlined" style={styles.formatChip} textStyle={styles.formatChipText}>
                    {track.format}
                    {track.bitrateKbps > 0 ? ` • ${track.bitrateKbps} kbps` : ''}
                  </Chip>
                </View>
              )}

              {/* Seek Slider */}
              <View style={styles.seekWrap}>
                <Slider
                  minimumValue={0}
                  maximumValue={maxDur}
                  value={Math.min(sliderVal, maxDur)}
                  minimumTrackTintColor={Colors.primary}
                  maximumTrackTintColor={Colors.surfaceHighest}
                  thumbTintColor={Colors.primaryBright}
                  onSlidingStart={(val) => {
                    setSeeking(true);
                    setSeekPreview(val);
                  }}
                  onValueChange={(val) => setSeekPreview(val)}
                  onSlidingComplete={(val) => {
                    setSeeking(false);
                    seekTo(val);
                  }}
                />
                <View style={styles.timeRow}>
                  <Text variant="labelSmall" style={styles.timeText}>
                    {formatDuration(sliderVal)}
                  </Text>
                  <Text variant="labelSmall" style={styles.timeText}>
                    {formatDuration(maxDur)}
                  </Text>
                </View>
              </View>

              {/* Main Transport Controls */}
              <View style={styles.controlsRow}>
                <IconButton
                  icon="shuffle"
                  size={24}
                  iconColor={shuffleEnabled ? Colors.primaryBright : Colors.textMuted}
                  onPress={toggleShuffle}
                />
                <IconButton
                  icon="skip-previous"
                  size={36}
                  iconColor={Colors.text}
                  onPress={skipToPrevious}
                />
                <TouchableRipple
                  borderless
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    togglePlayPause();
                  }}
                  style={styles.playFab}>
                  <MaterialCommunityIcons
                    name={isPlaying ? 'pause' : 'play'}
                    size={40}
                    color={Colors.onPrimary}
                  />
                </TouchableRipple>
                <IconButton
                  icon="skip-next"
                  size={36}
                  iconColor={Colors.text}
                  onPress={skipToNext}
                />
                <IconButton
                  icon={repeatMode === 'one' ? 'repeat-once' : 'repeat'}
                  size={24}
                  iconColor={repeatMode !== 'off' ? Colors.primaryBright : Colors.textMuted}
                  onPress={cycleRepeatMode}
                />
              </View>

              {/* Bottom Utility Row */}
              <View style={styles.utilityRow}>
                <TouchableRipple
                  onPress={() => setPlaylistOpen(true)}
                  style={styles.utilityBtn}>
                  <View style={styles.utilityInner}>
                    <MaterialCommunityIcons name="playlist-plus" size={22} color={Colors.textMuted} />
                    <Text variant="labelSmall" style={styles.utilityLabel}>
                      Add to Playlist
                    </Text>
                  </View>
                </TouchableRipple>
                <TouchableRipple
                  onPress={() => setSleepOpen(true)}
                  style={styles.utilityBtn}>
                  <View style={styles.utilityInner}>
                    <MaterialCommunityIcons
                      name="sleep"
                      size={22}
                      color={sleepTimerSeconds > 0 ? Colors.primaryBright : Colors.textMuted}
                    />
                    <Text variant="labelSmall" style={styles.utilityLabel}>
                      {sleepTimerSeconds > 0 ? formatSleepTimer(sleepTimerSeconds) : 'Sleep Timer'}
                    </Text>
                  </View>
                </TouchableRipple>
              </View>
            </View>
          )}
        </LinearGradient>
      </Animated.View>

      <SleepTimerDialog visible={sleepOpen} onDismiss={() => setSleepOpen(false)} />
      <PlaylistPickerDialog
        visible={playlistOpen}
        trackId={track.id}
        trackTitle={track.title}
        onDismiss={() => setPlaylistOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  sheet: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
    backgroundColor: Colors.background,
  },
  root: {
    flex: 1,
  },
  handleBarWrap: {
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  topLabel: {
    color: Colors.primaryBright,
    letterSpacing: 1.4,
    fontWeight: '700',
  },
  topSub: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  artContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 14,
  },
  artFrame: {
    borderRadius: 20,
    backgroundColor: '#05080F',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  titleMeta: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    color: Colors.text,
    fontWeight: '800',
  },
  artist: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  formatChip: {
    backgroundColor: 'transparent',
    borderColor: Colors.outline,
  },
  formatChipText: {
    color: Colors.textMuted,
    fontSize: 11.5,
  },
  seekWrap: {
    marginTop: 14,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    marginTop: -2,
  },
  timeText: {
    color: Colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  playFab: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilityRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 14,
    marginBottom: 6,
  },
  utilityBtn: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  utilityInner: {
    alignItems: 'center',
    gap: 4,
  },
  utilityLabel: {
    color: Colors.textMuted,
    fontSize: 11.5,
  },
  queueList: {
    flex: 1,
  },
  queueContent: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  queueRow: {
    borderRadius: 12,
    marginVertical: 2,
  },
  queueRowActive: {
    backgroundColor: 'rgba(76, 155, 255, 0.14)',
  },
  queueRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  queueMeta: {
    flex: 1,
    marginLeft: 12,
  },
  queueTitle: {
    color: Colors.text,
  },
  queueArtist: {
    color: Colors.textMuted,
  },
  queueDur: {
    color: Colors.textSubtle,
    fontVariant: ['tabular-nums'],
  },
});
