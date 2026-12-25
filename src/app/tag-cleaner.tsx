import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Directory, File, Paths } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { Button, IconButton, Snackbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { EditTrackDialog } from '@/components/EditTrackDialog';
import { ImageCropperModal } from '@/components/ImageCropperModal';
import { OnlineImagePickerModal } from '@/components/OnlineImagePickerModal';
import { downloadImageWithFallback, searchArtistImagesPage } from '@/services/artistLookup';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';

/**
 * Guided Batch Cover & Tag Cleaner: finds tracks missing artwork or marked "Unknown Artist"
 * and lets you fix them one-by-one or auto-fetch covers from free Wikimedia Commons!
 */
export default function TagCleanerScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tracks = useLibraryStore((s) => s.tracks);
  const artworkMap = useLibraryStore((s) => s.artworkMap);
  const updateTrackMeta = useLibraryStore((s) => s.updateTrackMeta);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [searchTrack, setSearchTrack] = useState<Track | null>(null);
  const [cropState, setCropState] = useState<{ track: Track; uri: string } | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);

  const needsFix = useMemo(
    () =>
      tracks.filter((t) => {
        const hasArt = !!(t.artworkUri && t.artworkUri.includes('_hq.jpg')) || !!artworkMap[t.id];
        const badArtist = !t.artist || t.artist.toLowerCase() === 'unknown artist';
        return !hasArt || badArtist;
      }),
    [tracks, artworkMap]
  );

  const saveRemoteCover = async (track: Track, imageUrl: string) => {
    const customDir = new Directory(Paths.document, 'custom_art');
    if (!customDir.exists) {
      customDir.create({ intermediates: true, idempotent: true });
    }
    const safeId = track.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dest = new File(customDir, `${safeId}_${Date.now()}_hq.jpg`);
    const downloaded = await downloadImageWithFallback(imageUrl, dest);
    await updateTrackMeta(track.id, {
      title: track.title,
      artist: track.artist,
      album: track.album,
      year: track.year,
      trackNumber: track.trackNumber,
      artworkUri: downloaded.uri,
    });
  };

  const handleAutoFetchBatch = async () => {
    if (autoRunning) return;
    const missing = needsFix
      .filter((t) => !(t.artworkUri && t.artworkUri.includes('_hq.jpg')) && !artworkMap[t.id])
      .slice(0, 10);
    if (missing.length === 0) {
      setSnack('No missing covers left in top queue!');
      return;
    }
    setAutoRunning(true);
    let fixed = 0;
    try {
      for (const t of missing) {
        const q = t.artist && t.artist.toLowerCase() !== 'unknown artist' ? `${t.artist} ${t.album !== 'Unknown Album' ? t.album : ''}`.trim() : t.title;
        const page = await searchArtistImagesPage(q, 0, 3);
        const first = page.items[0];
        if (first) {
          try {
            await saveRemoteCover(t, first.thumbUrl || first.fullUrl);
            fixed++;
          } catch {
            // Skip failed download and keep going
          }
        }
      }
      setSnack(`Auto-fetched ${fixed} of ${missing.length} missing covers!`);
    } finally {
      setAutoRunning(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Text variant="titleLarge" style={styles.title}>
            Cover & Tag Cleaner
          </Text>
          <Text variant="labelSmall" style={styles.sub}>
            {needsFix.length} songs missing cover or artist
          </Text>
        </View>
        <Button
          compact
          mode="contained"
          loading={autoRunning}
          disabled={autoRunning || needsFix.length === 0}
          buttonColor={Colors.primary}
          textColor="#FFFFFF"
          onPress={() => void handleAutoFetchBatch()}>
          Auto-Fix 10
        </Button>
      </View>

      {needsFix.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="check-decagram" size={56} color="#2BA640" />
          <Text variant="titleMedium" style={{ color: '#FFFFFF', fontWeight: '700', marginTop: 12 }}>
            All tracks look clean!
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 14,
            paddingBottom: currentTrackId ? 140 + insets.bottom : 32 + insets.bottom,
          }}>
          {needsFix.slice(0, 80).map((t) => {
            const hasArt = !!(t.artworkUri && t.artworkUri.includes('_hq.jpg')) || !!artworkMap[t.id];
            const badArtist = !t.artist || t.artist.toLowerCase() === 'unknown artist';
            return (
              <View key={t.id} style={styles.row}>
                <AlbumArt trackId={t.id} contentUri={t.contentUri} artworkUri={t.artworkUri} size={48} radius={10} />
                <View style={styles.meta}>
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {t.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.rowSub}>
                    {!hasArt ? 'Missing cover' : ''}
                    {!hasArt && badArtist ? ' • ' : ''}
                    {badArtist ? 'Unknown artist' : t.artist}
                  </Text>
                </View>
                <IconButton icon="image-search-outline" iconColor="#FFFFFF" onPress={() => setSearchTrack(t)} />
                <IconButton icon="pencil-outline" iconColor={Colors.primaryBright} onPress={() => setEditingTrack(t)} />
              </View>
            );
          })}
        </ScrollView>
      )}

      <EditTrackDialog track={editingTrack} onDismiss={() => setEditingTrack(null)} />

      <OnlineImagePickerModal
        visible={!!searchTrack}
        initialQuery={
          searchTrack
            ? searchTrack.artist !== 'Unknown Artist'
              ? `${searchTrack.album !== 'Unknown Album' ? searchTrack.album : searchTrack.title} ${searchTrack.artist}`
              : searchTrack.title
            : ''
        }
        title="Pick Cover Art"
        onSelect={async (img) => {
          if (!searchTrack) return;
          const target = searchTrack;
          const tempDir = new Directory(Paths.cache, 'crop_tmp');
          if (!tempDir.exists) {
            tempDir.create({ intermediates: true, idempotent: true });
          }
          const destFile = new File(tempDir, `clean_${Date.now()}.jpg`);
          const downloaded = await downloadImageWithFallback(img.fullUrl || img.thumbUrl, destFile);
          setCropState({ track: target, uri: downloaded.uri });
        }}
        onDismiss={() => setSearchTrack(null)}
      />

      <ImageCropperModal
        visible={!!cropState}
        imageUri={cropState?.uri ?? null}
        title="Crop Cover Art"
        onConfirm={async (croppedUri) => {
          if (!cropState) return;
          const target = cropState.track;
          const customDir = new Directory(Paths.document, 'custom_art');
          if (!customDir.exists) {
            customDir.create({ intermediates: true, idempotent: true });
          }
          const safeId = target.id.replace(/[^a-zA-Z0-9_-]/g, '_');
          const dest = new File(customDir, `${safeId}_${Date.now()}_hq.jpg`);
          new File(croppedUri).copy(dest);
          await updateTrackMeta(target.id, {
            title: target.title,
            artist: target.artist,
            album: target.album,
            year: target.year,
            trackNumber: target.trackNumber,
            artworkUri: dest.uri,
          });
          setCropState(null);
          setSnack(`Updated cover for "${target.title}"`);
        }}
        onCancel={() => setCropState(null)}
      />

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={2400}>
        <Text style={{ color: '#FFFFFF' }}>{snack}</Text>
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
    paddingBottom: 8,
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  sub: {
    color: '#9E9E9E',
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121212',
    borderRadius: 14,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 4,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#222222',
  },
  meta: {
    flex: 1,
    marginLeft: 12,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14.5,
  },
  rowSub: {
    color: Colors.primaryBright,
    fontSize: 12,
    marginTop: 2,
  },
});
