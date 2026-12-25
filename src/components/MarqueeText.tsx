import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

interface Props {
  text: string;
  style?: StyleProp<TextStyle>;
  /** Pause at start/end of scroll in ms */
  pauseMs?: number;
  /** Scroll speed in px per second */
  speedPxPerSec?: number;
  /** Disable scrolling (shows static text) when offscreen/inactive */
  active?: boolean;
}

/**
 * Bulletproof Android Fabric + iOS horizontal marquee text.
 * Uses a non-interactive horizontal ScrollView purely so Yoga measures the
 * text's TRUE natural width & height (never collapses to 0), then translates
 * on the GPU thread via Reanimated only when text overflows its container.
 */
export function MarqueeText({
  text,
  style,
  pauseMs = 1300,
  speedPxPerSec = 30,
  active = true,
}: Props) {
  const [containerW, setContainerW] = useState(0);
  const [textW, setTextW] = useState(0);
  const translateX = useSharedValue(0);

  const overflow = Math.max(0, Math.ceil(textW - containerW));

  useEffect(() => {
    cancelAnimation(translateX);
    translateX.value = 0;

    if (!active || containerW <= 0 || textW <= 0 || overflow <= 4) {
      return;
    }

    const travelMs = Math.max(1200, Math.round((overflow / speedPxPerSec) * 1000));
    const returnMs = Math.max(600, Math.round(travelMs * 0.55));
    translateX.value = withRepeat(
      withSequence(
        withDelay(pauseMs, withTiming(-overflow, { duration: travelMs, easing: Easing.linear })),
        withDelay(pauseMs, withTiming(0, { duration: returnMs, easing: Easing.out(Easing.quad) }))
      ),
      -1,
      false
    );

    return () => {
      cancelAnimation(translateX);
      translateX.value = 0;
    };
  }, [text, active, containerW, textW, overflow, pauseMs, speedPxPerSec, translateX]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (Math.abs(w - containerW) > 1) setContainerW(w);
      }}>
      <ScrollView
        horizontal
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        pointerEvents="none"
        onContentSizeChange={(w) => {
          if (Math.abs(w - textW) > 1) setTextW(w);
        }}>
        <Animated.View style={animStyle}>
          <Text numberOfLines={1} style={style}>
            {text}
          </Text>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    overflow: 'hidden',
  },
});
