import React, { useEffect } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Colors } from '@/theme/tokens';

interface Props {
  active: boolean;
}

const RUNNER_RATIO = 0.36;

/** Full-width non-obstructive Material hairline shimmer bar flush under the header. */
export function HeaderScanBar({ active }: Props) {
  const progress = useSharedValue(0);
  const opacity = useSharedValue(0);
  const trackWidth = useSharedValue(0);

  useEffect(() => {
    if (active) {
      opacity.set(withTiming(1, { duration: 140 }));
      progress.set(0);
      progress.set(
        withRepeat(
          withTiming(1, { duration: 1050, easing: Easing.inOut(Easing.cubic) }),
          -1,
          false
        )
      );
    } else {
      opacity.set(withTiming(0, { duration: 220 }));
      cancelAnimation(progress);
    }
    return () => {
      cancelAnimation(progress);
    };
  }, [active, opacity, progress]);

  const handleLayout = (e: LayoutChangeEvent) => {
    trackWidth.set(e.nativeEvent.layout.width);
  };

  const trackStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  // Compute pixel translateX against measured parent width so runner sweeps edge-to-edge!
  const barStyle = useAnimatedStyle(() => {
    const tw = trackWidth.value;
    const bw = tw * RUNNER_RATIO;
    const tx = interpolate(progress.value, [0, 1], [-bw, tw]);
    return {
      width: bw,
      transform: [{ translateX: tx }],
    };
  });

  return (
    <Animated.View pointerEvents="none" onLayout={handleLayout} style={[styles.track, trackStyle]}>
      <Animated.View style={[styles.runner, barStyle]}>
        <View style={styles.runnerCore} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 2,
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  runner: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: '100%',
  },
  runnerCore: {
    flex: 1,
    borderRadius: 1,
    backgroundColor: Colors.primary,
  },
});
