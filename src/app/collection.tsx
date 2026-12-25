import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { ArtworkPreviewModal } from '@/components/ArtworkPreviewModal';
import { PlaylistPickerDialog } from '@/components/PlaylistPickerDialog';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';
import { formatTotalDuration } from '@/utils/format';

export default function CollectionScreen() {
  const { type, key, title } = useLocalSearchParams<{
    type: 'album' | 'artist' | 'folder';
    key: string;
    title: string;
  }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const allTracks = useLibraryStore((s) => s.tracks);
  const artistImageMap = useLibraryStore((s) => s.artistImageMap);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTracks = usePlayerStore((s) => s.playTracks);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [addAllOpen, setAddAllOpen] = useState(false);
  const [artPreviewOpen, setArtPreviewOpen] = useState(false);

  const tracks = useMemo(() => {
    if (!key) return [];
    if (type === 'album') {
      return allTracks
        .filter((t) => `${t.album.toLowerCase()}__${t.artist.toLowerCase()}` === key)
        .sort((a, b) => a.trackNumber - b.trackNumber || a.title.localeCompare(b.title));
    }
    if (type === 'artist') {
      return allTracks.filter((t) => t.artist.toLowerCase() === key);
    }
    return allTracks.filter((t) => (t.folderPath || t.folderName) === key);
  }, [allTracks, type, key]);

  const sample = tracks[0];
  const heroArtUri =
    type === 'artist' && key
      ? artistImageMap[key] ?? sample?.artworkUri
      : sample?.artworkUri;
  const totalMs = tracks.reduce((sum, t) => sum + t.durationMs, 0);

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={[Colors.gradientTop, Colors.gradientMid, Colors.background]}
        locations={[0, 0.55, 1]}
        style={[styles.hero, { paddingTop: insets.top + 4 }]}>
        <View style={styles.navBar}>
          <IconButton icon="arrow-left" iconColor={Colors.text} onPress={() => router.back()} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {type === 'artist' && (
              <Button
                compact
                mode="text"
                icon="account-details-outline"
                textColor={Colors.text}
                onPress={() =>
                  router.push({
                    pathname: '/artist-info' as never,
                    params: { name: title ?? key ?? '' },
                  } as never)
                }>
                About
              </Button>
            )}
            {tracks.length > 0 && (
              <Button
                compact
                mode="text"
                icon="playlist-plus"
                textColor={Colors.primaryBright}
                onPress={() => setAddAllOpen(true)}>
                Add All
              </Button>
            )}
          </View>
        </View>
        <View style={styles.heroBody}>
          <Pressable onPress={() => setArtPreviewOpen(true)}>
            <AlbumArt
              trackId={sample?.id}
              contentUri={sample?.contentUri}
              artworkUri={heroArtUri}
              size={78}
              radius={type === 'artist' ? 39 : 16}
            />
          </Pressable>
          <View style={styles.heroMeta}>
            <Text variant="labelSmall" style={styles.kicker}>
              {(type ?? 'collection').toUpperCase()}
            </Text>
            <Text variant="headlineSmall" numberOfLines={2} style={styles.title}>
              {title ?? 'Collection'}
            </Text>
            <Text variant="labelSmall" style={styles.stats}>
              {tracks.length} tracks • {formatTotalDuration(totalMs)}
            </Text>
          </View>
        </View>
        {tracks.length > 0 && (
          <View style={styles.actionRow}>
            <Button
              mode="contained"
              icon="play"
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}
              style={styles.actionBtn}
              onPress={() => playTracks(tracks, 0)}>
              Play All
            </Button>
            <Button
              mode="outlined"
              icon="shuffle"
              textColor={Colors.primaryBright}
              style={[styles.actionBtn, styles.shuffleBtn]}
              onPress={() => playShuffled(tracks)}>
              Shuffle
            </Button>
          </View>
        )}
      </LinearGradient>

      <FlashList
        data={tracks}
        keyExtractor={(item: Track) => item.id}
        contentContainerStyle={{ paddingBottom: currentTrackId ? 132 + insets.bottom : Math.max(insets.bottom, 28) }}
        renderItem={({ item, index }: { item: Track; index: number }) => (
          <TrackRow
            track={item}
            isCurrent={item.id === currentTrackId}
            isPlaying={isPlaying}
            subtitleExtra={
              type === 'album' && item.trackNumber > 0 ? `#${item.trackNumber}` : item.album
            }
            onPress={() => playTracks(tracks, index)}
            onMorePress={() => setMenuTrack(item)}
          />
        )}
      />

      <TrackOptionsSheet
        track={menuTrack}
        onDismiss={() => setMenuTrack(null)}
        onAddToPlaylist={(t) => setPlaylistTrack(t)}
      />
      <PlaylistPickerDialog
        visible={!!playlistTrack || addAllOpen}
        trackId={playlistTrack?.id ?? null}
        trackIds={addAllOpen ? tracks.map((t) => t.id) : undefined}
        trackTitle={addAllOpen ? `All ${tracks.length} tracks from ${title ?? 'collection'}` : playlistTrack?.title}
        onDismiss={() => {
          setPlaylistTrack(null);
          setAddAllOpen(false);
        }}
      />
      <ArtworkPreviewModal
        visible={artPreviewOpen}
        artworkUri={heroArtUri}
        title={title ?? 'Collection'}
        subtitle={`${tracks.length} tracks`}
        onDismiss={() => setArtPreviewOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  hero: {
    paddingBottom: 16,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingRight: 12,
  },
  heroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 16,
  },
  heroMeta: {
    flex: 1,
  },
  kicker: {
    color: Colors.primaryBright,
    letterSpacing: 1.4,
    fontWeight: '700',
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
    marginTop: 2,
  },
  stats: {
    color: Colors.textMuted,
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    marginTop: 18,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 14,
  },
  shuffleBtn: {
    borderColor: Colors.outline,
  },
});
