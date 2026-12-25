import React from 'react';
import { StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { IconButton, ProgressBar, Surface, Text, TouchableRipple } from 'react-native-paper';
import { AlbumArt } from './AlbumArt';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';

export function MiniPlayer() {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const skipToNext = usePlayerStore((s) => s.skipToNext);
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen);

  const track = useLibraryStore((s) => (currentTrackId ? s.trackMap[currentTrackId] : undefined));

  if (!track) return null;

  const progress = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;

  return (
    <Surface style={styles.container} elevation={4}>
      <ProgressBar progress={progress} color={Colors.primary} style={styles.progress} />
      <TouchableRipple
        onPress={() => setNowPlayingOpen(true)}
        rippleColor="rgba(76, 155, 255, 0.14)">
        <View style={styles.row}>
          <AlbumArt
            trackId={track.id}
            contentUri={track.contentUri}
            artworkUri={track.artworkUri}
            size={44}
            radius={8}
            fit="contain"
          />
          <View style={styles.meta}>
            <Text variant="bodyMedium" numberOfLines={1} style={styles.title}>
              {track.title}
            </Text>
            <Text variant="bodySmall" numberOfLines={1} style={styles.artist}>
              {track.artist}
            </Text>
          </View>
          <IconButton
            icon={isPlaying ? 'pause' : 'play'}
            size={26}
            iconColor={Colors.text}
            style={styles.iconBtn}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              togglePlayPause();
            }}
          />
          <IconButton
            icon="skip-next"
            size={24}
            iconColor={Colors.textMuted}
            style={styles.iconBtn}
            onPress={skipToNext}
          />
        </View>
      </TouchableRipple>
    </Surface>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 8,
    marginBottom: 6,
    borderRadius: 16,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.outline,
    overflow: 'hidden',
  },
  progress: {
    height: 2,
    backgroundColor: 'rgba(76, 155, 255, 0.16)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 4,
  },
  meta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 4,
  },
  title: {
    color: Colors.text,
    fontWeight: '600',
  },
  artist: {
    color: Colors.textMuted,
    marginTop: 1,
  },
  iconBtn: {
    margin: 0,
  },
});
