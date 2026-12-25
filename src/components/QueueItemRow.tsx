import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text, TouchableRipple } from 'react-native-paper';
import Animated, {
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

interface QueueItemRowProps {
  item: Track;
  index: number;
  totalCount: number;
  isCurrent: boolean;
  accent: string;
  onPress: () => void;
  onRemove: (index: number) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
}

export function QueueItemRow({
  item,
  index,
  totalCount,
  isCurrent,
  accent,
  onPress,
  onRemove,
  onMove,
}: QueueItemRowProps) {
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const isDragging = useSharedValue(false);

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

  // Swipe left to remove
  const swipeGesture = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      if (e.translationX < 0) {
        translateX.set(e.translationX);
      } else {
        translateX.set(0);
      }
    })
    .onEnd((e) => {
      if (e.translationX < -90 || e.velocityX < -600) {
        translateX.set(withTiming(-420, { duration: 160 }, () => {
          runOnJS(triggerRemove)();
        }));
      } else {
        translateX.set(withTiming(0, { duration: 160 }));
      }
    });

  // Drag handle up/down to reorder
  const dragGesture = Gesture.Pan()
    .activeOffsetY([-4, 4])
    .failOffsetX([-20, 20])
    .onStart(() => {
      isDragging.set(true);
      runOnJS(triggerDragStartHaptic)();
    })
    .onUpdate((e) => {
      translateY.set(e.translationY);
    })
    .onEnd((e) => {
      const deltaRows = Math.round(e.translationY / QUEUE_ROW_HEIGHT);
      const targetIdx = Math.max(0, Math.min(totalCount - 1, index + deltaRows));
      isDragging.set(false);
      translateY.set(0);
      runOnJS(triggerMove)(targetIdx);
    });

  const rowStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: isDragging.value ? 1.02 : 1 },
    ],
    zIndex: isDragging.value ? 50 : 1,
    elevation: isDragging.value ? 8 : 0,
    opacity: isDragging.value ? 0.94 : 1,
  }));

  const deleteBgStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, -translateX.value / 70)),
  }));

  return (
    <View style={styles.outerWrap}>
      {/* Red delete reveal behind row when swiping left */}
      <Animated.View style={[styles.deleteBackdrop, deleteBgStyle]}>
        <MaterialCommunityIcons name="trash-can-outline" size={22} color="#FFFFFF" />
        <Text variant="labelSmall" style={styles.deleteText}>
          Remove
        </Text>
      </Animated.View>

      <GestureDetector gesture={swipeGesture}>
        <Animated.View style={[styles.rowWrap, rowStyle]}>
          <TouchableRipple
            onPress={onPress}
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
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    position: 'relative',
    marginVertical: 2,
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
    backgroundColor: '#0A0D14',
    borderRadius: 12,
  },
  queueRow: {
    borderRadius: 12,
    minHeight: QUEUE_ROW_HEIGHT,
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
