import React, { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Text } from 'react-native-paper';
import { AlbumArt } from './AlbumArt';
import { MarqueeText } from './MarqueeText';
import { ScalePressable } from './ScalePressable';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';
import { formatDuration } from '@/utils/format';

interface Props {
  track: Track;
  isCurrent?: boolean;
  isPlaying?: boolean;
  isHighlighted?: boolean;
  autoScrollTitle?: boolean;
  subtitleExtra?: string;
  onPress: () => void;
  onMorePress: () => void;
}

export const TrackRow = memo(function TrackRow({
  track,
  isCurrent = false,
  isPlaying = false,
  isHighlighted = false,
  autoScrollTitle = false,
  subtitleExtra,
  onPress,
  onMorePress,
}: Props) {
  const handleLongPress = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onMorePress();
  };

  return (
    <ScalePressable
      activeScale={0.975}
      onPress={onPress}
      onLongPress={handleLongPress}
      delayLongPress={260}
      android_ripple={{ color: 'rgba(76, 155, 255, 0.16)' }}
      style={[
        styles.row,
        isCurrent && styles.rowActive,
        isHighlighted && styles.rowHighlighted,
      ]}>
      <View style={styles.inner}>
        <View style={styles.artWrap}>
          <AlbumArt
            trackId={track.id}
            contentUri={track.contentUri}
            artworkUri={track.artworkUri}
            size={48}
            radius={10}
          />
          {isCurrent && (
            <View style={styles.playingOverlay}>
              <MaterialCommunityIcons
                name={isPlaying ? 'equalizer' : 'pause'}
                size={20}
                color={Colors.primaryBright}
              />
            </View>
          )}
        </View>

        <View style={styles.meta}>
          {isCurrent || autoScrollTitle ? (
            <MarqueeText
              text={track.title}
              active={isCurrent || autoScrollTitle}
              speedPxPerSec={26}
              style={[styles.title, isCurrent && styles.titleActive]}
            />
          ) : (
            <Text
              variant="bodyLarge"
              numberOfLines={1}
              style={styles.title}>
              {track.title}
            </Text>
          )}
          <Text variant="bodySmall" numberOfLines={1} style={styles.subtitle}>
            {track.artist}
            {subtitleExtra ? ` • ${subtitleExtra}` : ''}
          </Text>
        </View>

        <View style={styles.trailing}>
          {track.isFavorite && (
            <MaterialCommunityIcons
              name="heart"
              size={14}
              color={Colors.primary}
              style={styles.favIcon}
            />
          )}
          <Text variant="labelSmall" style={styles.duration}>
            {formatDuration(track.durationMs)}
          </Text>
          <Pressable
            onPress={onMorePress}
            hitSlop={10}
            android_ripple={{ color: 'rgba(76, 155, 255, 0.2)', borderless: true, radius: 18 }}
            style={styles.moreBtn}>
            <MaterialCommunityIcons name="dots-vertical" size={20} color={Colors.textMuted} />
          </Pressable>
        </View>
      </View>
    </ScalePressable>
  );
});

const styles = StyleSheet.create({
  row: {
    borderRadius: 12,
    marginHorizontal: 8,
    marginVertical: 1,
    overflow: 'hidden',
  },
  rowActive: {
    backgroundColor: 'rgba(76, 155, 255, 0.11)',
  },
  rowHighlighted: {
    backgroundColor: 'rgba(76, 155, 255, 0.24)',
    borderWidth: 1,
    borderColor: Colors.primaryBright,
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 4,
  },
  artWrap: {
    position: 'relative',
  },
  playingOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 6,
  },
  title: {
    color: Colors.text,
    fontWeight: '500',
    fontSize: 15,
  },
  titleActive: {
    color: Colors.primaryBright,
    fontWeight: '700',
  },
  subtitle: {
    color: Colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  favIcon: {
    marginRight: 4,
  },
  duration: {
    color: Colors.textSubtle,
    fontVariant: ['tabular-nums'],
    marginRight: 2,
  },
  moreBtn: {
    padding: 8,
    borderRadius: 18,
  },
});
