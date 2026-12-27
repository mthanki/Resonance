import React, { useLayoutEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text, TouchableRipple } from 'react-native-paper';
import Animated, {
  type SharedValue,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { AlbumArt } from './AlbumArt';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';
import { formatDuration } from '@/utils/format';

export const QUEUE_ROW_HEIGHT = 60;
export const QUEUE_ROW_GAP = 4; // marginVertical: 2 top + 2 bottom
export const QUEUE_ROW_STRIDE = QUEUE_ROW_HEIGHT + QUEUE_ROW_GAP;

interface QueueItemRowProps {
  item: Track;
  index: number;
  totalCount: number;
  isCurrent: boolean;
  accent: string;
  activeDragIndex: SharedValue<number>;
  activeDragTarget: SharedValue<number>;
  activeDragY: SharedValue<number>;
  onDragStateChange: (dragging: boolean) => void;
  onPress: () => void;
  onLongPress?: () => void;
  onRemove: (index: number) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
}

export function QueueItemRow({
  item,
  index,
  totalCount,
  isCurrent,
  accent,
  activeDragIndex,
  activeDragTarget,
  activeDragY,
  onDragStateChange,
  onPress,
  onLongPress,
  onRemove,
  onMove,
}: QueueItemRowProps) {
  const translateX = useSharedValue(0);
  const pressScale = useSharedValue(1);

  // Reset horizontal swipe offset if this slot receives a different item after remove/reorder
  useLayoutEffect(() => {
    translateX.set(0);
  }, [item.id, index, translateX]);

  const triggerRemove = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onRemove(index);
  };

  const triggerMove = (targetIdx: number) => {
    if (targetIdx !== index) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onMove(index, targetIdx);
    }
  };

  const triggerDragStartHaptic = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const triggerSlotTickHaptic = () => {
    void Haptics.selectionAsync();
  };

  // Swipe left to remove (disabled while any row is being reordered)
  const swipeGesture = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      if (activeDragIndex.value !== -1) return;
      if (e.translationX < 0) {
        translateX.set(e.translationX);
      } else {
        translateX.set(0);
      }
    })
    .onEnd((e) => {
      if (activeDragIndex.value !== -1) {
        translateX.set(0);
        return;
      }
      if (e.translationX < -90 || e.velocityX < -600) {
        translateX.set(
          withTiming(-420, { duration: 160 }, (finished) => {
            if (finished) {
              runOnJS(triggerRemove)();
            }
          })
        );
      } else {
        translateX.set(withTiming(0, { duration: 160 }));
      }
    });

  // Drag handle up/down to reorder with live sibling displacement
  const dragGesture = Gesture.Pan()
    .minDistance(0)
    .activeOffsetY([-2, 2])
    .failOffsetX([-24, 24])
    .shouldCancelWhenOutside(false)
    .onBegin(() => {
      runOnJS(onDragStateChange)(true);
    })
    .onStart(() => {
      activeDragIndex.set(index);
      activeDragTarget.set(index);
      activeDragY.set(0);
      runOnJS(triggerDragStartHaptic)();
    })
    .onUpdate((e) => {
      const minY = -index * QUEUE_ROW_STRIDE;
      const maxY = (totalCount - 1 - index) * QUEUE_ROW_STRIDE;
      const clampedY = Math.max(minY, Math.min(maxY, e.translationY));
      activeDragY.set(clampedY);

      const deltaRows = Math.round(clampedY / QUEUE_ROW_STRIDE);
      const nextTarget = Math.max(0, Math.min(totalCount - 1, index + deltaRows));
      if (nextTarget !== activeDragTarget.value) {
        activeDragTarget.set(nextTarget);
        runOnJS(triggerSlotTickHaptic)();
      }
    })
    .onEnd(() => {
      const finalTarget = activeDragTarget.value;
      if (finalTarget < 0 || finalTarget >= totalCount || finalTarget === index) {
        activeDragY.set(
          withTiming(0, { duration: 120 }, (finished) => {
            if (finished && activeDragIndex.value === index) {
              activeDragIndex.set(-1);
              activeDragTarget.set(-1);
              activeDragY.set(0);
            }
          })
        );
        return;
      }
      const snapY = (finalTarget - index) * QUEUE_ROW_STRIDE;
      activeDragY.set(
        withTiming(snapY, { duration: 120 }, (finished) => {
          if (finished && activeDragIndex.value === index) {
            runOnJS(triggerMove)(finalTarget);
          }
        })
      );
    })
    .onFinalize((_, success) => {
      runOnJS(onDragStateChange)(false);
      if (!success && activeDragIndex.value === index) {
        activeDragIndex.set(-1);
        activeDragTarget.set(-1);
        activeDragY.set(0);
      }
    });

  // Outer vertical displacement & elevation (never clipped by swipe-to-delete overflow)
  const outerReorderStyle = useAnimatedStyle(() => {
    const from = activeDragIndex.value;
    const to = activeDragTarget.value;

    if (from === -1) {
      return {
        transform: [{ translateY: 0 }, { scale: 1 }],
        zIndex: 1,
        elevation: 0,
        opacity: 1,
      };
    }

    if (from === index) {
      return {
        transform: [{ translateY: activeDragY.value }, { scale: 1.025 }],
        zIndex: 100,
        elevation: 10,
        opacity: 0.96,
      };
    }

    let shift = 0;
    if (from < to && index > from && index <= to) {
      shift = -QUEUE_ROW_STRIDE;
    } else if (from > to && index >= to && index < from) {
      shift = QUEUE_ROW_STRIDE;
    }

    return {
      transform: [{ translateY: withTiming(shift, { duration: 150 }) }, { scale: 1 }],
      zIndex: 1,
      elevation: 0,
      opacity: 1,
    };
  });

  // Inner horizontal swipe-left delete translation + subtle press-in scale
  const swipeRowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { scale: pressScale.value }],
  }));

  const deleteBgStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, -translateX.value / 70)),
  }));

  return (
    <Animated.View style={[styles.outerWrap, outerReorderStyle]}>
      <View style={styles.clipWrap}>
        {/* Red delete reveal behind row when swiping left */}
        <Animated.View style={[styles.deleteBackdrop, deleteBgStyle]}>
          <MaterialCommunityIcons name="trash-can-outline" size={22} color="#FFFFFF" />
          <Text variant="labelSmall" style={styles.deleteText}>
            Remove
          </Text>
        </Animated.View>

        <GestureDetector gesture={swipeGesture}>
          <Animated.View style={[styles.rowWrap, swipeRowStyle]}>
            <TouchableRipple
              onPress={onPress}
              onPressIn={() => pressScale.set(withTiming(0.965, { duration: 75 }))}
              onPressOut={() => pressScale.set(withTiming(1, { duration: 120 }))}
              onLongPress={
                onLongPress
                  ? () => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      onLongPress();
                    }
                  : undefined
              }
              delayLongPress={260}
              rippleColor="rgba(255, 255, 255, 0.14)"
              style={[
                styles.queueRow,
                isCurrent && {
                  backgroundColor: `${accent}22`,
                  borderColor: `${accent}55`,
                  borderWidth: 1,
                },
              ]}>
              <View style={styles.queueRowInner}>
                <AlbumArt
                  trackId={item.id}
                  contentUri={item.contentUri}
                  artworkUri={item.artworkUri}
                  size={42}
                  radius={8}
                  fit="cover"
                />
                <View style={styles.queueMeta}>
                  <Text
                    variant="bodyMedium"
                    numberOfLines={1}
                    style={[
                      styles.queueTitle,
                      isCurrent && { color: accent, fontWeight: '700' },
                    ]}>
                    {item.title}
                  </Text>
                  <Text variant="bodySmall" numberOfLines={1} style={styles.queueArtist}>
                    {item.artist}
                  </Text>
                </View>
                <Text variant="labelSmall" style={styles.queueDur}>
                  {formatDuration(item.durationMs)}
                </Text>
                <GestureDetector gesture={dragGesture}>
                  <View style={styles.dragHandle}>
                    <MaterialCommunityIcons
                      name="drag-horizontal-variant"
                      size={22}
                      color="rgba(255,255,255,0.55)"
                    />
                  </View>
                </GestureDetector>
              </View>
            </TouchableRipple>
          </Animated.View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    position: 'relative',
    height: QUEUE_ROW_HEIGHT,
    marginVertical: QUEUE_ROW_GAP / 2,
    borderRadius: 12,
  },
  clipWrap: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  deleteBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#C62828',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 18,
    gap: 6,
    borderRadius: 12,
  },
  deleteText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  rowWrap: {
    flex: 1,
    backgroundColor: '#0A0D14',
    borderRadius: 12,
  },
  queueRow: {
    flex: 1,
    borderRadius: 12,
    height: QUEUE_ROW_HEIGHT,
    justifyContent: 'center',
  },
  queueRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 4,
  },
  queueMeta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 6,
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
    marginRight: 4,
  },
  dragHandle: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
