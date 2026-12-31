import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text } from 'react-native-paper';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  NativeResonanceVisualizerView,
  ResonanceAudio,
} from '../../modules/resonance-audio';
import { usePlayerStore } from '@/store/usePlayerStore';

let lastVisualizerStyle = 0;
let savedBtSyncMs = 180;
let savedOtherSyncMs = 0;

const VISUALIZER_STYLES = [
  { id: 'itunes', label: 'iTunes', icon: 'creation' as const },
  { id: 'halo', label: 'Halo', icon: 'white-balance-sunny' as const },
  { id: 'aurora', label: 'Aurora', icon: 'gradient-vertical' as const },
  { id: 'horizon', label: 'Horizon', icon: 'ray-start-arrow' as const },
  { id: 'prism', label: 'Prism', icon: 'equalizer' as const },
  { id: 'melody', label: 'Melody', icon: 'sine-wave' as const },
  { id: 'sphere', label: 'Sphere', icon: 'globe-model' as const },
];

interface Props {
  visible: boolean;
  isPlaying: boolean;
  artworkUri: string | null;
  title: string;
  artist: string;
  colors: [string, string, string];
  orb: string;
  accent: string;
  transitionProgress: SharedValue<number>;
  insetsTop: number;
  insetsBottom: number;
  onTogglePlayPause: () => void;
  onCycleNext: () => void;
  onSelectMode: (mode: 'art' | 'visualizer' | 'lyrics') => void;
}

export function ArtVisualizerOverlay({
  visible,
  isPlaying,
  title,
  artist,
  colors,
  accent,
  transitionProgress,
  insetsTop,
  insetsBottom,
  onTogglePlayPause,
  onCycleNext,
  onSelectMode,
}: Props) {
  const [styleIdx, setStyleIdx] = useState(lastVisualizerStyle);
  const outputDevice = usePlayerStore((s) => s.outputDevice);
  const isBluetooth = outputDevice === 'bluetooth';
  const [btOffsetMs, setBtOffsetMs] = useState(savedBtSyncMs);
  const [otherOffsetMs, setOtherOffsetMs] = useState(savedOtherSyncMs);
  const [showSyncControl, setShowSyncControl] = useState(false);
  const [editingSyncText, setEditingSyncText] = useState<string | null>(null);
  const activeSyncMs = isBluetooth ? btOffsetMs : otherOffsetMs;

  const setSyncValue = useCallback(
    (next: number) => {
      const val = Number.isFinite(next) ? Math.round(next) : 0;
      if (isBluetooth) {
        setBtOffsetMs(val);
        savedBtSyncMs = val;
      } else {
        setOtherOffsetMs(val);
        savedOtherSyncMs = val;
      }
    },
    [isBluetooth]
  );

  const adjustSync = useCallback(
    (delta: number) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (isBluetooth) {
        setBtOffsetMs((prev) => {
          const next = prev + delta;
          savedBtSyncMs = next;
          return next;
        });
      } else {
        setOtherOffsetMs((prev) => {
          const next = prev + delta;
          savedOtherSyncMs = next;
          return next;
        });
      }
    },
    [isBluetooth]
  );

  const commitSyncInput = useCallback(() => {
    if (editingSyncText !== null) {
      const parsed = parseInt(editingSyncText.trim(), 10);
      if (!Number.isNaN(parsed)) {
        setSyncValue(parsed);
      }
      setEditingSyncText(null);
    }
  }, [editingSyncText, setSyncValue]);

  const chromeFade = useSharedValue(1);
  const swipeHintY = useSharedValue(0);

  const paletteColors = useMemo(
    () => [colors[0], colors[1], colors[2], accent],
    [colors, accent]
  );

  useEffect(() => {
    ResonanceAudio.setVisualizerEnabled(visible);
    return () => {
      if (visible) {
        ResonanceAudio.setVisualizerEnabled(false);
      }
    };
  }, [visible]);

  const switchStyle = useCallback(
    (dir: 1 | -1) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setStyleIdx((prev) => {
        const next = (prev + dir + VISUALIZER_STYLES.length) % VISUALIZER_STYLES.length;
        lastVisualizerStyle = next;
        return next;
      });
      swipeHintY.set(dir * 26);
      chromeFade.set(0.35);
      swipeHintY.set(withSpring(0, { damping: 20, stiffness: 260, mass: 0.7 }));
      chromeFade.set(withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }));
    },
    [swipeHintY, chromeFade]
  );

  // YT Shorts–style vertical swipe to switch native 60/120 FPS visualizer styles
  const verticalSwipe = Gesture.Pan()
    .enabled(visible)
    .activeOffsetY([-14, 14])
    .failOffsetX([-28, 28])
    .onEnd((e) => {
      if (e.translationY < -52 || e.velocityY < -420) {
        runOnJS(switchStyle)(1);
      } else if (e.translationY > 52 || e.velocityY > 420) {
        runOnJS(switchStyle)(-1);
      }
    });

  const rootAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(transitionProgress.value, [0, 0.25, 1], [0, 0.72, 1]),
    transform: [{ scale: interpolate(transitionProgress.value, [0, 1], [0.95, 1]) }],
  }));

  const topChromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(transitionProgress.value, [0.35, 1], [0, 1]),
    transform: [{ translateY: interpolate(transitionProgress.value, [0.35, 1], [-14, 0]) }],
  }));

  const bottomChromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(transitionProgress.value, [0.3, 1], [0, 1]),
    transform: [{ translateY: interpolate(transitionProgress.value, [0.3, 1], [18, 0]) }],
  }));

  const stylePillAnimStyle = useAnimatedStyle(() => ({
    opacity: chromeFade.value,
    transform: [{ translateY: swipeHintY.value }],
  }));

  const activeStyleMeta = VISUALIZER_STYLES[styleIdx];

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.root, rootAnimStyle]}>
      {/* Hardware-accelerated native Kotlin 60/120 FPS Canvas visualizer (zero JS bridge!) */}
      {ResonanceAudio.isAvailable && (
        <NativeResonanceVisualizerView
          active={visible}
          isPlaying={isPlaying}
          styleIndex={styleIdx}
          syncOffsetMs={activeSyncMs}
          colors={paletteColors}
          style={StyleSheet.absoluteFill}
        />
      )}

      {/* Subtle top/bottom fade scrims for crisp text readability */}
      <GestureDetector gesture={verticalSwipe}>
        <Pressable onPress={onCycleNext} style={StyleSheet.absoluteFill} />
      </GestureDetector>

      {/* YT Shorts–style vertical indicator dots on right edge */}
      <Animated.View pointerEvents="none" style={[styles.railDots, topChromeStyle]}>
        {VISUALIZER_STYLES.map((st, idx) => (
          <View key={st.id} style={[styles.railDot, idx === styleIdx && styles.railDotActive]} />
        ))}
      </Animated.View>

      {/* Top floating chrome: always 1 tap back to normal Art or jump to Lyrics */}
      <Animated.View
        pointerEvents="box-none"
        style={[styles.topChrome, { top: insetsTop + 10 }, topChromeStyle]}>
        <Pressable hitSlop={10} onPress={() => onSelectMode('art')} style={styles.pillBtn}>
          <MaterialCommunityIcons name="arrow-left" size={16} color="#FFFFFF" />
          <Text style={styles.pillBtnText}>Art</Text>
        </Pressable>

        <View style={styles.modeSwitch}>
          <Pressable hitSlop={6} onPress={() => onSelectMode('art')} style={styles.modeChip}>
            <Text style={styles.modeChipText}>Art</Text>
          </Pressable>
          <View style={[styles.modeChip, styles.modeChipActive]}>
            <Text style={[styles.modeChipText, styles.modeChipTextActive]}>Vis</Text>
          </View>
          <Pressable hitSlop={6} onPress={() => onSelectMode('lyrics')} style={styles.modeChip}>
            <Text style={styles.modeChipText}>Lyrics</Text>
          </Pressable>
        </View>

        <Pressable hitSlop={10} onPress={onTogglePlayPause} style={styles.playMiniBtn}>
          <MaterialCommunityIcons
            name={isPlaying ? 'pause' : 'play'}
            size={18}
            color="#FFFFFF"
          />
        </Pressable>
      </Animated.View>

      {/* Bottom floating style switcher chip + BT sync chip + track caption */}
      <Animated.View
        pointerEvents="box-none"
        style={[styles.bottomChrome, { bottom: Math.max(insetsBottom, 20) + 18 }, bottomChromeStyle]}>
        <View style={styles.chipRow} pointerEvents="box-none">
          <Animated.View style={stylePillAnimStyle}>
            <Pressable hitSlop={8} onPress={() => switchStyle(1)} style={styles.stylePill}>
              <MaterialCommunityIcons name={activeStyleMeta.icon} size={14} color="#FFFFFF" />
              <Text style={styles.stylePillText}>{activeStyleMeta.label}</Text>
              <MaterialCommunityIcons
                name="unfold-more-horizontal"
                size={14}
                color="rgba(255,255,255,0.65)"
              />
            </Pressable>
          </Animated.View>

          <Pressable
            hitSlop={8}
            onPress={() => setShowSyncControl((v) => !v)}
            style={styles.syncChip}>
            <MaterialCommunityIcons
              name={isBluetooth ? 'bluetooth-audio' : 'timer-sync-outline'}
              size={13}
              color="#FFFFFF"
            />
            <Text style={styles.syncChipText}>{activeSyncMs}ms</Text>
          </Pressable>
        </View>

        {showSyncControl && (
          <View style={styles.syncAdjustRow}>
            <Pressable hitSlop={6} onPress={() => adjustSync(-100)} style={styles.syncStepWideBtn}>
              <Text style={styles.syncStepText}>−100</Text>
            </Pressable>
            <Pressable hitSlop={6} onPress={() => adjustSync(-25)} style={styles.syncStepBtn}>
              <MaterialCommunityIcons name="minus" size={14} color="#FFFFFF" />
            </Pressable>
            {editingSyncText !== null ? (
              <TextInput
                value={editingSyncText}
                onChangeText={setEditingSyncText}
                onBlur={commitSyncInput}
                onSubmitEditing={commitSyncInput}
                keyboardType="numbers-and-punctuation"
                returnKeyType="done"
                autoFocus
                selectTextOnFocus
                style={styles.syncInput}
                placeholderTextColor="rgba(255,255,255,0.45)"
                placeholder="ms"
              />
            ) : (
              <Pressable hitSlop={6} onPress={() => setEditingSyncText(String(activeSyncMs))}>
                <Text style={styles.syncLabelText}>
                  {isBluetooth ? 'BT' : 'Sync'}: {activeSyncMs} ms
                </Text>
              </Pressable>
            )}
            <Pressable hitSlop={6} onPress={() => adjustSync(25)} style={styles.syncStepBtn}>
              <MaterialCommunityIcons name="plus" size={14} color="#FFFFFF" />
            </Pressable>
            <Pressable hitSlop={6} onPress={() => adjustSync(100)} style={styles.syncStepWideBtn}>
              <Text style={styles.syncStepText}>+100</Text>
            </Pressable>
          </View>
        )}
        <Text numberOfLines={2} style={styles.trackTitle} pointerEvents="none">
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.trackArtist} pointerEvents="none">
          {artist}
        </Text>
        <Text style={styles.hintText} pointerEvents="none">
          {isPlaying
            ? 'Swipe up/down for styles • Tap for lyrics'
            : 'Paused • Swipe up/down for styles'}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    zIndex: 25,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  railDots: {
    position: 'absolute',
    right: 12,
    top: '44%',
    alignItems: 'center',
    gap: 7,
    zIndex: 30,
  },
  railDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.3)',
  },
  railDotActive: {
    height: 18,
    backgroundColor: '#FFFFFF',
  },
  topChrome: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  pillBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  modeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeChipActive: {
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  modeChipText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11.5,
    fontWeight: '700',
  },
  modeChipTextActive: {
    color: '#0B0B0F',
  },
  playMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  bottomChrome: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    gap: 4,
    zIndex: 30,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  stylePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  syncChipText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  syncAdjustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    marginBottom: 6,
  },
  syncStepBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  syncStepWideBtn: {
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  syncStepText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  syncInput: {
    minWidth: 68,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  syncLabelText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  stylePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  trackTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  trackArtist: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 14.5,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  hintText: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 11.5,
    marginTop: 4,
    letterSpacing: 0.2,
  },
});
