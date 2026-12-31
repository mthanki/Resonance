import { useLibraryStore } from '@/store/useLibraryStore';
import { useRouter } from 'expo-router';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';
import { formatDuration, formatSleepTimer } from '@/utils/format';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, Dimensions, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Chip, IconButton, ProgressBar, Surface, Text, TouchableRipple } from 'react-native-paper';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Rect, Stop, RadialGradient as SvgRadialGradient } from 'react-native-svg';
import { ResonanceAudio, type ArtworkPalette } from '../../modules/resonance-audio';
import { AlbumArt } from './AlbumArt';
import { ArtLyricsOverlay } from './ArtLyricsOverlay';
import { ArtVisualizerOverlay } from './ArtVisualizerOverlay';
import { ArtworkPreviewModal } from './ArtworkPreviewModal';
import { LyricsModal } from './LyricsModal';
import { MarqueeText } from './MarqueeText';
import { PlaylistPickerDialog } from './PlaylistPickerDialog';
import { QueueItemRow } from './QueueItemRow';
import { SleepTimerDialog } from './SleepTimerDialog';
import { SpeedPitchModal } from './SpeedPitchModal';
import { TrackOptionsSheet } from './TrackOptionsSheet';
import type { Track } from '@/types/music';

const { height: SCREEN_H, width: SCREEN_W } = Dimensions.get('window');
const MINI_HEIGHT = 64;
const ART_SIZE = Math.min(SCREEN_W - 48, 340);
const QUEUE_SHEET_HEIGHT = Math.round(SCREEN_H * 0.72);
const QUEUE_PEEK_HEIGHT = 56;

const SPRING_CONFIG = {
  damping: 26,
  stiffness: 230,
  mass: 0.9,
};

// Vibrant fallback palette ONLY when a track truly has no album art
const NO_ART_PALETTE: [string, string, string] = ['#1251D4', '#0EB5C9', '#0EA87B'];
const NO_ART_ORB = '#0A2C78';
const NO_ART_ACCENT = '#38BDF8';
const NO_ART_SURFACE = '#071422';

// Module-level cache of real pixel-extracted album art palettes
const extractedPaletteCache = new Map<string, ArtworkPalette>();

function toResolvedPalette(extracted: ArtworkPalette | null) {
  if (!extracted) {
    return { colors: NO_ART_PALETTE, orb: NO_ART_ORB, accent: NO_ART_ACCENT, surface: NO_ART_SURFACE };
  }
  return {
    colors: [extracted.primary, extracted.secondary, extracted.tertiary] as [string, string, string],
    orb: extracted.tertiary,
    accent: extracted.accent,
    surface: extracted.surface,
  };
}

// Estimate visual orbit speed (rad/s) + beat frequency (rad/s) matched to track feel/length
function getTrackTempo(durationMs: number | undefined, seed: string | undefined): {
  orbitSpeed: number;
  beatFreq: number;
} {
  let hash = 0;
  const s = seed || 'resonance';
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 17 + s.charCodeAt(i)) | 0;
  }
  const variance = (Math.abs(hash) % 100) / 100;
  // Approximate 96..134 BPM pulse feel
  const bpm = durationMs && durationMs < 180000 ? 118 + variance * 16 : durationMs && durationMs > 280000 ? 94 + variance * 14 : 104 + variance * 18;
  const beatFreq = (bpm / 60) * Math.PI * 2;
  const orbitSpeed = 0.65 + (bpm - 94) * 0.01;
  return { orbitSpeed, beatFreq };
}

interface Props {
  dockBottom: number;
  miniBottomInset?: number;
}

/**
 * Single continuous morphing player (like Spotify / YouTube Music):
 *   - progress = 0: compact docked mini-player at bottom
 *   - progress = 1: full-screen Now Playing view
 * Drag UP from the mini-player to expand smoothly, or drag DOWN from the
 * handle/header/artwork to collapse smoothly right back into itself.
 */
export function ExpandablePlayer({ dockBottom, miniBottomInset = 0 }: Props) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const expanded = usePlayerStore((s) => s.nowPlayingOpen);
  const setExpanded = usePlayerStore((s) => s.setNowPlayingOpen);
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
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const track = useLibraryStore((s) => (currentTrackId ? s.trackMap[currentTrackId] : undefined));
  const storeArt = useLibraryStore((s) => (currentTrackId ? s.artworkMap[currentTrackId] : undefined));
  const activeArtUri = track?.artworkUri ?? storeArt ?? null;
  // Track previous palette for smooth cross-fade when changing songs
  const [prevPalette, setPrevPalette] = useState<ArtworkPalette | null>(null);
  const [extractedPalette, setExtractedPalette] = useState<ArtworkPalette | null>(() =>
    activeArtUri ? extractedPaletteCache.get(activeArtUri) ?? null : null
  );
  const paletteFade = useSharedValue(1);

  const commitPalette = (next: ArtworkPalette | null) => {
    setPrevPalette(extractedPalette);
    setExtractedPalette(next);
    paletteFade.value = 0;
    paletteFade.value = withTiming(1, { duration: 750, easing: Easing.out(Easing.cubic) });
  };

  // Dynamically extract REAL dominant colors from the album art image pixels
  useEffect(() => {
    let cancelled = false;
    if (!activeArtUri) {
      commitPalette(null);
      return;
    }
    const cached = extractedPaletteCache.get(activeArtUri);
    if (cached) {
      commitPalette(cached);
      return;
    }
    void ResonanceAudio.getArtworkColors(activeArtUri).then((res) => {
      if (cancelled) return;
      if (res) {
        extractedPaletteCache.set(activeArtUri, res);
        commitPalette(res);
      } else {
        commitPalette(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeArtUri]);

  const palette = toResolvedPalette(extractedPalette);
  const oldPalette = toResolvedPalette(prevPalette);
  const paletteCrossfadeStyle = useAnimatedStyle(() => ({
    opacity: paletteFade.value,
  }));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const showAudioMetadata = useSettingsStore((s) => s.settings.showAudioMetadata);

  const [seeking, setSeeking] = useState(false);
  const [sliderAnchor, setSliderAnchor] = useState(0);
  const [seekPreview, setSeekPreview] = useState(0);
  const [showQueue, setShowQueue] = useState(false);
  const [queueDisplayLimit, setQueueDisplayLimit] = useState(80);
  const [isQueueDragging, setIsQueueDragging] = useState(false);
  const queueSheetY = useSharedValue(QUEUE_SHEET_HEIGHT);
  const queueDragStartY = useSharedValue(QUEUE_SHEET_HEIGHT);
  const queueScrollY = useSharedValue(0);
  const queuePullActive = useSharedValue(false);
  const queueScrollAnchorY = useSharedValue(0);
  const activeDragIndex = useSharedValue(-1);
  const activeDragTarget = useSharedValue(-1);
  const activeDragY = useSharedValue(0);
  const dragCommitPendingRef = useRef(false);

  const handleQueueScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      queueScrollY.set(e.contentOffset.y);
    },
  });

  // Reset drag shared values in the same commit as the reordered queue array (zero flicker)
  useLayoutEffect(() => {
    if (dragCommitPendingRef.current) {
      dragCommitPendingRef.current = false;
      activeDragIndex.set(-1);
      activeDragTarget.set(-1);
      activeDragY.set(0);
    }
  }, [queue, activeDragIndex, activeDragTarget, activeDragY]);

  const handleQueueMove = useCallback(
    (fromIndex: number, toIndex: number) => {
      dragCommitPendingRef.current = true;
      moveQueueItem(fromIndex, toIndex);
    },
    [moveQueueItem]
  );
  const [sleepOpen, setSleepOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [queueMenuItem, setQueueMenuItem] = useState<{ track: Track; index: number } | null>(null);
  const [queuePlaylistTrack, setQueuePlaylistTrack] = useState<Track | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [artMode, setArtMode] = useState<'art' | 'visualizer' | 'lyrics'>('art');
  const [speedOpen, setSpeedOpen] = useState(false);
  const [artPreviewOpen, setArtPreviewOpen] = useState(false);

  // 0 = minimized, 1 = expanded
  const progress = useSharedValue(expanded ? 1 : 0);
  const dragStartProgress = useSharedValue(0);
  const gestureMode = useSharedValue(0); // 0=none, 1=expand, 2=decide, 3=collapse, 4=queue
  const visualizerOverlayProgress = useSharedValue(0);
  const lyricsOverlayProgress = useSharedValue(0);

  useEffect(() => {
    visualizerOverlayProgress.set(
      withTiming(artMode === 'visualizer' ? 1 : 0, {
        duration: 420,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      })
    );
    lyricsOverlayProgress.set(
      withTiming(artMode === 'lyrics' ? 1 : 0, {
        duration: 300,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      })
    );
  }, [artMode, visualizerOverlayProgress, lyricsOverlayProgress]);

  const handleArtTap = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setArtMode((prev) =>
      prev === 'art' ? 'visualizer' : prev === 'visualizer' ? 'lyrics' : 'art'
    );
  };

  const handleSelectArtMode = (mode: 'art' | 'visualizer' | 'lyrics') => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setArtMode(mode);
  };

  // Smooth optical blur-fade + scale settle animation when changing songs (locked 120Hz GPU)
  const trackSwap = useSharedValue(1);
  const blurVeil = useSharedValue(0);

  useEffect(() => {
    if (!track?.id) return;
    trackSwap.value = 0;
    trackSwap.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
    blurVeil.value = 0.28;
    blurVeil.value = withTiming(0, { duration: 360, easing: Easing.out(Easing.quad) });
  }, [track?.id, trackSwap, blurVeil]);

  const artSwapStyle = useAnimatedStyle(() => ({
    opacity: interpolate(trackSwap.value, [0, 1], [0.3, 1]),
    transform: [
      { scale: interpolate(trackSwap.value, [0, 1], [0.94, 1]) },
    ],
  }));

  const textSwapStyle = useAnimatedStyle(() => ({
    opacity: interpolate(trackSwap.value, [0, 1], [0.25, 1]),
    transform: [
      { translateY: interpolate(trackSwap.value, [0, 1], [6, 0]) },
    ],
  }));

  const miniBlurVeilStyle = useAnimatedStyle(() => ({
    opacity: blurVeil.value,
  }));

  const artFadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(lyricsOverlayProgress.value, [0, 1], [1, 0.2]),
    transform: [{ scale: interpolate(lyricsOverlayProgress.value, [0, 1], [1, 0.95]) }],
  }));

  const normalHeaderAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(visualizerOverlayProgress.value, [0, 0.65], [1, 0], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(visualizerOverlayProgress.value, [0, 1], [0, -24], Extrapolation.CLAMP) },
    ],
  }));

  const artFrameTransitionStyle = useAnimatedStyle(() => ({
    opacity: interpolate(visualizerOverlayProgress.value, [0, 0.55], [1, 0], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(visualizerOverlayProgress.value, [0, 1], [1, 1.18], Extrapolation.CLAMP) },
    ],
  }));

  const normalControlsAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(visualizerOverlayProgress.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(visualizerOverlayProgress.value, [0, 1], [0, 48], Extrapolation.CLAMP) },
    ],
  }));

  const queuePeekHideStyle = useAnimatedStyle(() => ({
    opacity: interpolate(visualizerOverlayProgress.value, [0, 0.45], [1, 0], Extrapolation.CLAMP),
  }));

  const lyricsOverlayAnimStyle = useAnimatedStyle(() => ({
    opacity: lyricsOverlayProgress.value,
    transform: [
      { translateY: interpolate(lyricsOverlayProgress.value, [0, 1], [16, 0]) },
      { scale: interpolate(lyricsOverlayProgress.value, [0, 1], [0.96, 1]) },
    ],
  }));

  useEffect(() => {
    progress.value = withSpring(expanded ? 1 : 0, SPRING_CONFIG);
    if (!expanded) {
      setShowQueue(false);
      setArtMode('art');
    }
  }, [expanded, progress]);

  useEffect(() => {
    if (!expanded) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (artMode !== 'art') {
        setArtMode('art');
        return true;
      }
      if (showQueue) {
        setShowQueue(false);
        return true;
      }
      setExpanded(false);
      return true;
    });
    return () => sub.remove();
  }, [expanded, artMode, showQueue, setExpanded]);

  const setExpandedJs = (val: boolean) => setExpanded(val);
  const setShowQueueJs = (val: boolean) => setShowQueue(val);

  useEffect(() => {
    queueSheetY.value = withSpring(showQueue ? 0 : QUEUE_SHEET_HEIGHT, SPRING_CONFIG);
    if (!showQueue) {
      setQueueDisplayLimit(80);
    }
  }, [showQueue, queueSheetY]);

  const queueSheetPanGesture = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .failOffsetX([-20, 20])
    .onStart(() => {
      queueDragStartY.value = queueSheetY.value;
    })
    .onUpdate((e) => {
      const next = queueDragStartY.value + e.translationY;
      queueSheetY.value = Math.max(0, Math.min(QUEUE_SHEET_HEIGHT, next));
    })
    .onEnd((e) => {
      const shouldOpen =
        e.velocityY < -450
          ? true
          : e.velocityY > 450
            ? false
            : queueSheetY.value < QUEUE_SHEET_HEIGHT * 0.55;
      queueSheetY.value = withSpring(shouldOpen ? 0 : QUEUE_SHEET_HEIGHT, SPRING_CONFIG);
      runOnJS(setShowQueueJs)(shouldOpen);
    });

  const queueScrollGesture = Gesture.Native();
  const queueListPanGesture = Gesture.Pan()
    .enabled(showQueue && !isQueueDragging)
    .activeOffsetY([-9999, 6])
    .failOffsetY([-10, 9999])
    .failOffsetX([-24, 24])
    .onStart(() => {
      queuePullActive.set(false);
      queueScrollAnchorY.set(0);
    })
    .onUpdate((e) => {
      if (e.translationY <= 0) {
        if (queuePullActive.value) {
          queueSheetY.set(0);
        }
        return;
      }
      if (!queuePullActive.value) {
        if (queueScrollY.value <= 1) {
          queuePullActive.set(true);
          queueScrollAnchorY.set(e.translationY);
        } else {
          return;
        }
      }
      const delta = Math.max(0, e.translationY - queueScrollAnchorY.value);
      queueSheetY.set(Math.min(QUEUE_SHEET_HEIGHT, delta));
    })
    .onEnd((e) => {
      if (!queuePullActive.value) return;
      queuePullActive.set(false);
      const shouldClose =
        e.velocityY > 450 || queueSheetY.value > QUEUE_SHEET_HEIGHT * 0.25;
      queueSheetY.set(withSpring(shouldClose ? QUEUE_SHEET_HEIGHT : 0, SPRING_CONFIG));
      if (shouldClose) {
        runOnJS(setShowQueueJs)(false);
      }
    })
    .onFinalize(() => {
      if (queuePullActive.value) {
        queuePullActive.set(false);
        const shouldClose = queueSheetY.value > QUEUE_SHEET_HEIGHT * 0.25;
        queueSheetY.set(withSpring(shouldClose ? QUEUE_SHEET_HEIGHT : 0, SPRING_CONFIG));
        if (shouldClose) {
          runOnJS(setShowQueueJs)(false);
        }
      }
    });
  const queueListGesture = Gesture.Simultaneous(queueScrollGesture, queueListPanGesture);

  const queueSheetAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: queueSheetY.value }],
  }));

  const queueBackdropAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      queueSheetY.value,
      [0, QUEUE_SHEET_HEIGHT],
      [0.6, 0],
      Extrapolation.CLAMP
    ),
  }));

  const expandRange = Math.max(200, SCREEN_H - dockBottom - MINI_HEIGHT);

  const makeFullScreenPanGesture = (enabled = true) =>
    Gesture.Pan()
      .enabled(enabled)
      .activeOffsetY([-8, 8])
      .failOffsetX([-20, 20])
      .onStart(() => {
        dragStartProgress.set(progress.value);
        queueDragStartY.set(queueSheetY.value);
        if (progress.value < 0.5) {
          gestureMode.set(1); // expand mini -> full
        } else if (showQueue) {
          gestureMode.set(4); // drag queue sheet closed/open
        } else {
          gestureMode.set(2); // decide: swipe UP -> queue sheet, swipe DOWN -> collapse player
        }
      })
      .onUpdate((e) => {
        let mode = gestureMode.value;
        if (mode === 2) {
          if (e.translationY < -4) {
            mode = 4;
            gestureMode.set(4);
            queueDragStartY.set(queueSheetY.value);
          } else if (e.translationY > 4) {
            mode = 3;
            gestureMode.set(3);
          } else {
            return;
          }
        }

        if (mode === 4) {
          const nextY = queueDragStartY.value + e.translationY;
          queueSheetY.set(Math.max(0, Math.min(QUEUE_SHEET_HEIGHT, nextY)));
        } else {
          const next = dragStartProgress.value - e.translationY / expandRange;
          progress.set(Math.max(0, Math.min(1, next)));
        }
      })
      .onEnd((e) => {
        const mode = gestureMode.value;
        gestureMode.set(0);

        if (mode === 4) {
          const shouldOpen =
            e.velocityY < -350
              ? true
              : e.velocityY > 350
                ? false
                : queueSheetY.value < QUEUE_SHEET_HEIGHT * 0.65;
          queueSheetY.set(withSpring(shouldOpen ? 0 : QUEUE_SHEET_HEIGHT, SPRING_CONFIG));
          runOnJS(setShowQueueJs)(shouldOpen);
          return;
        }

        if (mode === 2) {
          if (e.translationY < -45 || e.velocityY < -350) {
            queueSheetY.set(withSpring(0, SPRING_CONFIG));
            runOnJS(setShowQueueJs)(true);
          }
          return;
        }

        const shouldExpand =
          e.velocityY < -550
            ? true
            : e.velocityY > 550
              ? false
              : dragStartProgress.value < 0.5
                ? progress.value > 0.22
                : progress.value > 0.78;
        progress.set(withSpring(shouldExpand ? 1 : 0, SPRING_CONFIG));
        runOnJS(setExpandedJs)(shouldExpand);
      })
      .onFinalize(() => {
        gestureMode.set(0);
      });

  const headerPanGesture = makeFullScreenPanGesture(artMode !== 'visualizer');
  const artPanGesture = makeFullScreenPanGesture(artMode === 'art');
  const controlsPanGesture = makeFullScreenPanGesture(artMode !== 'visualizer');
  const miniPanGesture = makeFullScreenPanGesture(true);

  const miniTotalHeight = MINI_HEIGHT + miniBottomInset;

  const containerStyle = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      height: interpolate(p, [0, 1], [miniTotalHeight, SCREEN_H], Extrapolation.CLAMP),
      bottom: interpolate(p, [0, 1], [dockBottom, 0], Extrapolation.CLAMP),
      left: 0,
      right: 0,
      borderRadius: 0,
      borderWidth: 0,
    };
  });

  const miniStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.24], [1, 0], Extrapolation.CLAMP),
  }));

  const fullStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.14, 0.55], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(progress.value, [0, 1], [24, 0], Extrapolation.CLAMP),
      },
    ],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.6], [0, 0.75], Extrapolation.CLAMP),
  }));

  if (!track) return null;

  const sliderVal = seeking ? seekPreview : positionMs;
  const maxDur = Math.max(1, durationMs || track.durationMs);
  const miniProgress = maxDur > 0 ? Math.min(1, Math.max(0, positionMs / maxDur)) : 0;
  const visibleQueueCount = !expanded
    ? 0
    : !showQueue
      ? Math.min(queue.length, 10)
      : Math.min(queue.length, Math.max(queueDisplayLimit, currentIndex + 40));
  const remainingQueueCount = Math.max(0, queue.length - visibleQueueCount);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Dimmed backdrop behind morphing player */}
      <Animated.View
        style={[styles.backdrop, backdropStyle]}
        pointerEvents="none"
      />

      <Animated.View style={[styles.container, containerStyle, { backgroundColor: '#121212' }]}>
        {/* ===== FULL-SCREEN LAYER ===== */}
        <Animated.View
          style={[StyleSheet.absoluteFill, fullStyle]}
          pointerEvents={expanded ? 'auto' : 'none'}>
          <View
            style={[
              styles.fullRoot,
              { paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 18) + 14 },
            ]}>
            {/* Extended album-art gradient filling further down the screen */}
            <LinearGradient
              colors={[oldPalette.colors[0], oldPalette.colors[0], oldPalette.surface, '#000000']}
              locations={[0, 0.30, 0.78, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <Animated.View style={[StyleSheet.absoluteFill, paletteCrossfadeStyle]} pointerEvents="none">
              <LinearGradient
                colors={[palette.colors[0], palette.colors[0], palette.surface, '#000000']}
                locations={[0, 0.30, 0.78, 1]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            </Animated.View>
            {/* Drag-down Handle + Header */}
            <GestureDetector gesture={headerPanGesture}>
              <Animated.View
                pointerEvents={artMode === 'visualizer' ? 'none' : 'auto'}
                style={normalHeaderAnimStyle}>
                <View style={styles.handleBarWrap}>
                  <View style={styles.handleBar} />
                </View>
                <View style={styles.topBar}>
                  <IconButton
                    icon="chevron-down"
                    size={28}
                    iconColor={Colors.text}
                    onPress={() => setExpanded(false)}
                  />
                  <View style={styles.topCenter}>
                    <Text variant="labelSmall" style={styles.topLabel}>
                      {showQueue ? `UP NEXT • ${queue.length} TRACKS` : 'NOW PLAYING'}
                    </Text>
                    <Text variant="labelMedium" numberOfLines={1} style={styles.topSub}>
                      {track.album}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <IconButton
                      icon="fullscreen"
                      size={22}
                      iconColor="#FFFFFF"
                      onPress={() => setArtPreviewOpen(true)}
                    />
                    <IconButton
                      icon={showQueue ? 'album' : 'playlist-music'}
                      size={24}
                      iconColor={showQueue ? '#FFFFFF' : 'rgba(255,255,255,0.7)'}
                      onPress={() => setShowQueue((q) => !q)}
                    />
                  </View>
                </View>
              </Animated.View>
            </GestureDetector>

            <View style={styles.content}>
              {/* Album Art (tap cycles: album art → full-screen reactive visualizer → synced lyrics; swipe up: Queue) */}
              <GestureDetector gesture={artPanGesture}>
                <Animated.View
                  pointerEvents={artMode === 'visualizer' ? 'none' : 'auto'}
                  style={[styles.artContainer, artFrameTransitionStyle]}>
                  <Animated.View style={artSwapStyle}>
                    <Surface style={[styles.artFrame, { width: ART_SIZE, height: ART_SIZE }]} elevation={5}>
                      <Pressable
                        disabled={artMode !== 'art'}
                        onPress={handleArtTap}
                        style={StyleSheet.absoluteFill}>
                        <Animated.View style={[StyleSheet.absoluteFill, artFadeStyle]}>
                          <AlbumArt
                            trackId={track.id}
                            contentUri={track.contentUri}
                            artworkUri={track.artworkUri}
                            size={ART_SIZE}
                            radius={14}
                            fit="cover"
                          />
                        </Animated.View>
                      </Pressable>
                      <Animated.View
                        pointerEvents={artMode === 'lyrics' ? 'auto' : 'none'}
                        style={[StyleSheet.absoluteFill, lyricsOverlayAnimStyle]}>
                        <ArtLyricsOverlay
                          visible={artMode === 'lyrics'}
                          track={track}
                          positionMs={positionMs}
                          size={ART_SIZE}
                          accent="#FFFFFF"
                          onClose={handleArtTap}
                          onOpenFullLyrics={() => {
                            setArtMode('art');
                            setLyricsOpen(true);
                          }}
                        />
                      </Animated.View>
                    </Surface>
                  </Animated.View>
                </Animated.View>
              </GestureDetector>

              {/* Lower section (title, seek bar, transport controls, utility buttons) — swipe up anywhere to drag Queue! */}
              <GestureDetector gesture={controlsPanGesture}>
                <Animated.View
                  pointerEvents={artMode === 'visualizer' ? 'none' : 'auto'}
                  style={normalControlsAnimStyle}>

                {/* Title + Favorite (also draggable!) */}
                  <Animated.View style={[styles.titleRow, textSwapStyle]}>
                    <View style={styles.titleMeta}>
                      <MarqueeText text={track.title} active={expanded} style={[styles.title, { fontSize: 23, lineHeight: 29 }]} />
                      <Pressable
                        hitSlop={6}
                        onPress={() => {
                          setExpanded(false);
                          router.push({
                            pathname: '/collection',
                            params: {
                              type: 'artist',
                              key: track.artist.toLowerCase(),
                              title: track.artist,
                            },
                          });
                        }}>
                        <MarqueeText text={track.artist} active={expanded} speedPxPerSec={24} style={[styles.artist, { fontSize: 16, lineHeight: 22 }]} />
                      </Pressable>
                    </View>
                    <IconButton
                      icon={track.isFavorite ? 'heart' : 'heart-outline'}
                      size={26}
                      iconColor={track.isFavorite ? '#FFFFFF' : 'rgba(255,255,255,0.68)'}
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        void toggleFavorite(track.id);
                      }}
                    />
                  </Animated.View>

                {/* Optional Codec/Bitrate Metadata */}
                {showAudioMetadata && (
                  <View style={styles.badgeRow}>
                    <Chip
                      compact
                      mode="outlined"
                      style={[styles.formatChip, { borderColor: `${palette.accent}66`, backgroundColor: `${palette.accent}18` }]}
                      textStyle={[styles.formatChipText, { color: palette.accent }]}>
                      {track.format}
                      {track.bitrateKbps > 0 ? ` • ${track.bitrateKbps} kbps` : ''}
                    </Chip>
                  </View>
                )}

                {/* Seek Slider — exact YT Music pure white track + thumb */}
                <View style={styles.seekWrap}>
                  <Slider
                    minimumValue={0}
                    maximumValue={maxDur}
                    value={Math.min(seeking ? sliderAnchor : positionMs, maxDur)}
                    minimumTrackTintColor="#FFFFFF"
                    maximumTrackTintColor="rgba(255,255,255,0.26)"
                    thumbTintColor="#FFFFFF"
                    onSlidingStart={(val) => {
                      setSliderAnchor(val);
                      setSeekPreview(val);
                      setSeeking(true);
                    }}
                    onValueChange={(val) => setSeekPreview(val)}
                    onSlidingComplete={(val) => {
                      const targetMs = Math.round(val);
                      setSeekPreview(targetMs);
                      seekTo(targetMs);
                      setSeeking(false);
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

                {/* Transport Controls — exact YT Music WHITE buttons */}
                <View style={styles.controlsRow}>
                  <IconButton
                    icon="shuffle"
                    size={24}
                    iconColor={shuffleEnabled ? '#FFFFFF' : 'rgba(255,255,255,0.55)'}
                    onPress={toggleShuffle}
                  />
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.22)"
                    onPress={skipToPrevious}
                    style={styles.skipBtn}>
                    <MaterialCommunityIcons name="skip-previous" size={34} color="#FFFFFF" />
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(0,0,0,0.2)"
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      togglePlayPause();
                    }}
                    style={[styles.playFab, { backgroundColor: '#FFFFFF' }]}>
                    <MaterialCommunityIcons
                      name={isPlaying ? 'pause' : 'play'}
                      size={40}
                      color="#000000"
                    />
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.22)"
                    onPress={skipToNext}
                    style={styles.skipBtn}>
                    <MaterialCommunityIcons name="skip-next" size={34} color="#FFFFFF" />
                  </TouchableRipple>
                  <IconButton
                    icon={repeatMode === 'one' ? 'repeat-once' : 'repeat'}
                    size={24}
                    iconColor={repeatMode !== 'off' ? '#FFFFFF' : 'rgba(255,255,255,0.55)'}
                    onPress={cycleRepeatMode}
                  />
                </View>

                {/* Bottom Utility Row */}
                <View style={styles.utilityRow}>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.2)"
                    onPress={() => setLyricsOpen(true)}
                    style={styles.utilityBtn}>
                    <View style={styles.utilityInner}>
                      <MaterialCommunityIcons name="script-text-outline" size={21} color={Colors.textMuted} />
                      <Text variant="labelSmall" style={styles.utilityLabel}>
                        Lyrics
                      </Text>
                    </View>
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.2)"
                    onPress={() => setSpeedOpen(true)}
                    style={styles.utilityBtn}>
                    <View style={styles.utilityInner}>
                      <MaterialCommunityIcons name="speedometer" size={21} color={Colors.textMuted} />
                      <Text variant="labelSmall" style={styles.utilityLabel}>
                        Speed
                      </Text>
                    </View>
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.2)"
                    onPress={() => setPlaylistOpen(true)}
                    style={styles.utilityBtn}>
                    <View style={styles.utilityInner}>
                      <MaterialCommunityIcons name="playlist-plus" size={21} color={Colors.textMuted} />
                      <Text variant="labelSmall" style={styles.utilityLabel}>
                        Playlist
                      </Text>
                    </View>
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.2)"
                    onPress={() => setSleepOpen(true)}
                    style={styles.utilityBtn}>
                    <View style={styles.utilityInner}>
                      <MaterialCommunityIcons
                        name="sleep"
                        size={21}
                        color={sleepTimerSeconds > 0 ? '#FFFFFF' : Colors.textMuted}
                      />
                      <Text
                        variant="labelSmall"
                        style={[
                          styles.utilityLabel,
                          sleepTimerSeconds > 0 && { color: '#FFFFFF' },
                        ]}>
                        {sleepTimerSeconds > 0 ? formatSleepTimer(sleepTimerSeconds) : 'Timer'}
                      </Text>
                    </View>
                  </TouchableRipple>
                  <TouchableRipple
                    borderless
                    rippleColor="rgba(255,255,255,0.2)"
                    onPress={() => {
                      setExpanded(false);
                      router.push('/drive' as never);
                    }}
                    style={styles.utilityBtn}>
                    <View style={styles.utilityInner}>
                      <MaterialCommunityIcons name="car-outline" size={21} color={Colors.textMuted} />
                      <Text variant="labelSmall" style={styles.utilityLabel}>
                        Big
                      </Text>
                    </View>
                  </TouchableRipple>
                </View>
                </Animated.View>
              </GestureDetector>
              </View>

            {/* Full-screen audio-reactive FFT visualizer (expands smoothly over entire Now Playing screen) */}
            <ArtVisualizerOverlay
              visible={expanded && artMode === 'visualizer'}
              isPlaying={isPlaying}
              artworkUri={activeArtUri}
              title={track.title}
              artist={track.artist}
              colors={palette.colors}
              orb={palette.orb}
              accent={palette.accent}
              transitionProgress={visualizerOverlayProgress}
              insetsTop={insets.top}
              insetsBottom={insets.bottom}
              onTogglePlayPause={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                togglePlayPause();
              }}
              onCycleNext={handleArtTap}
              onSelectMode={handleSelectArtMode}
            />

            {/* Always-mounted interactive Queue Bottom Sheet (follows finger 1:1!) */}
            <Animated.View
              pointerEvents={showQueue && artMode !== 'visualizer' ? 'auto' : 'none'}
              style={[styles.queueSheetBackdrop, queueBackdropAnimStyle]}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowQueue(false)} />
            </Animated.View>
            <Animated.View
              pointerEvents={artMode === 'visualizer' ? 'none' : 'auto'}
              style={[
                styles.queueSheet,
                {
                  height: QUEUE_SHEET_HEIGHT + QUEUE_PEEK_HEIGHT + Math.max(insets.bottom, 12),
                  paddingBottom: Math.max(insets.bottom, 12),
                },
                queueSheetAnimStyle,
                queuePeekHideStyle,
              ]}>
              <GestureDetector gesture={queueSheetPanGesture}>
                <Pressable
                  onPress={() => setShowQueue((q) => !q)}
                  style={styles.queueSheetHeader}>
                  <View style={styles.handleBar} />
                  <View style={styles.queueSheetTitleRow}>
                    <Text variant="labelLarge" style={styles.queueSheetTitle}>
                      Up Next • {queue.length}
                    </Text>
                    <MaterialCommunityIcons
                      name={showQueue ? 'chevron-down' : 'chevron-up'}
                      size={20}
                      color={Colors.textMuted}
                    />
                  </View>
                </Pressable>
              </GestureDetector>
              <Text variant="labelSmall" style={styles.queueHint}>
                Drag handle to reorder • Swipe left to remove
              </Text>
              <GestureDetector gesture={queueListGesture}>
                <Animated.ScrollView
                  scrollEnabled={!isQueueDragging}
                  bounces={false}
                  overScrollMode="never"
                  scrollEventThrottle={16}
                  onScroll={handleQueueScroll}
                  style={styles.queueList}
                  contentContainerStyle={styles.queueContent}>
                  {queue.slice(0, visibleQueueCount).map((item, idx) => (
                    <QueueItemRow
                      key={`${item.id}_${idx}`}
                      item={item}
                      index={idx}
                      totalCount={queue.length}
                      isCurrent={idx === currentIndex}
                      accent={palette.accent}
                      activeDragIndex={activeDragIndex}
                      activeDragTarget={activeDragTarget}
                      activeDragY={activeDragY}
                      onDragStateChange={setIsQueueDragging}
                      onPress={() => skipToQueueIndex(idx)}
                      onLongPress={() => setQueueMenuItem({ track: item, index: idx })}
                      onRemove={removeFromQueue}
                      onMove={handleQueueMove}
                    />
                  ))}
                  {showQueue && remainingQueueCount > 0 && (
                    <TouchableRipple
                      onPress={() => setQueueDisplayLimit((lim) => Math.max(lim, currentIndex + 40) + 80)}
                      style={styles.queueLoadMore}>
                      <Text variant="labelMedium" style={styles.queueLoadMoreText}>
                        Show {Math.min(80, remainingQueueCount)} more ({remainingQueueCount} remaining)
                      </Text>
                    </TouchableRipple>
                  )}
                </Animated.ScrollView>
              </GestureDetector>
            </Animated.View>
          </View>
        </Animated.View>

        {/* ===== MINI-PLAYER LAYER (draggable upward OR tap to expand!) ===== */}
        <Animated.View
          style={[styles.miniLayer, miniStyle, { height: miniTotalHeight, paddingBottom: miniBottomInset }]}
          pointerEvents={expanded ? 'none' : 'auto'}>
          <ProgressBar
            progress={miniProgress}
            color="#FFFFFF"
            style={[styles.miniProgress, { backgroundColor: 'rgba(255,255,255,0.2)' }]}
          />
          <GestureDetector gesture={miniPanGesture}>
            <Pressable style={styles.miniRow} onPress={() => setExpanded(true)}>
              <Animated.View style={artSwapStyle}>
                <AlbumArt
                  trackId={track.id}
                  contentUri={track.contentUri}
                  artworkUri={track.artworkUri}
                  size={50}
                  radius={10}
                  fit="cover"
                />
              </Animated.View>
              <Animated.View style={[styles.miniMeta, textSwapStyle]}>
                <MarqueeText text={track.title} active={!expanded} style={[styles.miniTitle, { fontSize: 14, lineHeight: 19 }]} />
                <MarqueeText text={track.artist} active={!expanded} speedPxPerSec={22} style={[styles.miniArtist, { fontSize: 12, lineHeight: 16 }]} />
              </Animated.View>
              <IconButton
                icon={isPlaying ? 'pause' : 'play'}
                size={26}
                iconColor={Colors.text}
                style={styles.miniIconBtn}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  togglePlayPause();
                }}
              />
              <IconButton
                icon="skip-next"
                size={24}
                iconColor={Colors.textMuted}
                style={styles.miniIconBtn}
                onPress={skipToNext}
              />
            </Pressable>
          </GestureDetector>
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: palette.accent },
              miniBlurVeilStyle,
            ]}
          />
        </Animated.View>
      </Animated.View>

      <SleepTimerDialog visible={sleepOpen} onDismiss={() => setSleepOpen(false)} />
      <PlaylistPickerDialog
        visible={playlistOpen}
        trackId={track.id}
        trackTitle={track.title}
        onDismiss={() => setPlaylistOpen(false)}
      />
      <ArtworkPreviewModal
        visible={artPreviewOpen}
        artworkUri={activeArtUri}
        title={track.title}
        subtitle={`${track.artist} • ${track.album}`}
        onDismiss={() => setArtPreviewOpen(false)}
      />
      <LyricsModal
        visible={lyricsOpen}
        track={track}
        positionMs={positionMs}
        accent="#FFFFFF"
        onSeek={seekTo}
        onDismiss={() => setLyricsOpen(false)}
      />
      <SpeedPitchModal visible={speedOpen} onDismiss={() => setSpeedOpen(false)} />
      <TrackOptionsSheet
        track={queueMenuItem?.track ?? null}
        onDismiss={() => setQueueMenuItem(null)}
        onAddToPlaylist={(t) => setQueuePlaylistTrack(t)}
        removeLabel="Remove from Queue"
        onRemoveFromPlaylist={() => {
          if (queueMenuItem) {
            removeFromQueue(queueMenuItem.index);
          }
        }}
      />
      <PlaylistPickerDialog
        visible={!!queuePlaylistTrack}
        trackId={queuePlaylistTrack?.id ?? null}
        trackTitle={queuePlaylistTrack?.title}
        onDismiss={() => setQueuePlaylistTrack(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  container: {
    position: 'absolute',
    backgroundColor: Colors.surfaceHigh,
    borderColor: Colors.outline,
    overflow: 'hidden',
    elevation: 12,
  },
  skipBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniLayer: {
    height: MINI_HEIGHT,
    justifyContent: 'center',
    backgroundColor: '#121212',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  miniProgress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: 'rgba(76, 155, 255, 0.16)',
  },
  miniRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 8,
  },
  miniMeta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 4,
  },
  miniTitle: {
    color: Colors.text,
    fontWeight: '600',
  },
  miniArtist: {
    color: Colors.textMuted,
    marginTop: 1,
  },
  miniIconBtn: {
    margin: 0,
  },
  fullRoot: {
    flex: 1,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  glowCenter: {
    position: 'absolute',
    width: SCREEN_W * 1.45,
    height: SCREEN_W * 1.45,
    left: (SCREEN_W - SCREEN_W * 1.45) / 2,
    top: (SCREEN_H - SCREEN_W * 1.45) / 2,
  },
  glowBL: {
    position: 'absolute',
    width: SCREEN_W * 1.6,
    height: SCREEN_W * 1.6,
    left: -SCREEN_W * 0.72,
    bottom: -SCREEN_W * 0.72,
  },
  glowBR: {
    position: 'absolute',
    width: SCREEN_W * 1.65,
    height: SCREEN_W * 1.65,
    right: -SCREEN_W * 0.74,
    bottom: -SCREEN_W * 0.74,
  },
  glowTR: {
    position: 'absolute',
    width: SCREEN_W * 1.5,
    height: SCREEN_W * 1.5,
    right: -SCREEN_W * 0.68,
    top: -SCREEN_W * 0.66,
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
    paddingHorizontal: 26,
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
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: QUEUE_PEEK_HEIGHT - 4,
  },
  utilityBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  utilityInner: {
    alignItems: 'center',
    gap: 4,
  },
  utilityLabel: {
    color: Colors.textMuted,
    fontSize: 11.5,
  },
  queueSheetBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
    zIndex: 35,
  },
  queueSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    backgroundColor: '#0E121A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  queueSheetHeader: {
    alignItems: 'center',
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  queueSheetTitleRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  queueSheetTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  queueList: {
    flex: 1,
  },
  queueContent: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 24,
  },
  queueLoadMore: {
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
  },
  queueLoadMoreText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  queueHint: {
    color: Colors.textSubtle,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 4,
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
    marginRight: 2,
  },
  queueActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  queueActionBtn: {
    margin: 0,
    width: 28,
    height: 28,
  },
});
