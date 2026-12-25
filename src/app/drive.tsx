import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { IconButton, Text, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { formatDuration } from '@/utils/format';

/**
 * High-contrast Drive / Big Buttons Mode (no shake-to-skip — just huge tactile controls).
 */
export default function DriveModeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const skipToNext = usePlayerStore((s) => s.skipToNext);
  const skipToPrevious = usePlayerStore((s) => s.skipToPrevious);
  const track = useLibraryStore((s) => (currentTrackId ? s.trackMap[currentTrackId] : undefined));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 24) + 20 }]}>
      <View style={styles.top}>
        <IconButton icon="close" size={30} iconColor="#FFFFFF" onPress={() => router.back()} />
        <Text variant="labelLarge" style={styles.kicker}>
          BIG BUTTONS MODE
        </Text>
        <IconButton
          icon={track?.isFavorite ? 'heart' : 'heart-outline'}
          size={30}
          iconColor="#FFFFFF"
          onPress={() => {
            if (!track) return;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            void toggleFavorite(track.id);
          }}
        />
      </View>

      <View style={styles.meta}>
        <AlbumArt
          trackId={track?.id}
          contentUri={track?.contentUri}
          artworkUri={track?.artworkUri}
          size={136}
          radius={18}
          fit="cover"
        />
        <Text variant="headlineMedium" numberOfLines={2} style={styles.title}>
          {track?.title ?? 'Nothing Playing'}
        </Text>
        <Text variant="titleMedium" numberOfLines={1} style={styles.artist}>
          {track?.artist ?? 'Select a song to start'}
        </Text>
        {track && (
          <Text variant="labelLarge" style={styles.time}>
            {formatDuration(positionMs)} / {formatDuration(durationMs || track.durationMs)}
          </Text>
        )}
      </View>

      {/* Huge high-contrast tactile controls */}
      <View style={styles.controls}>
        <TouchableRipple
          borderless
          rippleColor="rgba(255,255,255,0.22)"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            skipToPrevious();
          }}
          style={styles.bigSideBtn}>
          <MaterialCommunityIcons name="skip-previous" size={56} color="#FFFFFF" />
        </TouchableRipple>

        <TouchableRipple
          borderless
          rippleColor="rgba(0,0,0,0.2)"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            togglePlayPause();
          }}
          style={styles.hugePlayBtn}>
          <MaterialCommunityIcons name={isPlaying ? 'pause' : 'play'} size={72} color="#000000" />
        </TouchableRipple>

        <TouchableRipple
          borderless
          rippleColor="rgba(255,255,255,0.22)"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            skipToNext();
          }}
          style={styles.bigSideBtn}>
          <MaterialCommunityIcons name="skip-next" size={56} color="#FFFFFF" />
        </TouchableRipple>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kicker: {
    color: '#AAAAAA',
    letterSpacing: 1.8,
    fontWeight: '700',
  },
  meta: {
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 22,
  },
  artist: {
    color: '#BBBBBB',
    marginTop: 6,
    textAlign: 'center',
  },
  time: {
    color: '#888888',
    marginTop: 8,
    fontVariant: ['tabular-nums'],
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
    gap: 12,
  },
  bigSideBtn: {
    flex: 1,
    height: 112,
    borderRadius: 28,
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2E2E2E',
  },
  hugePlayBtn: {
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
