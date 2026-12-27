import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Dialog, Divider, List, Modal, Portal, Text } from 'react-native-paper';
import { AlbumArt } from './AlbumArt';
import { ArtworkPreviewModal } from './ArtworkPreviewModal';
import { EditTrackDialog } from './EditTrackDialog';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';
import { formatDuration, formatFileSize, formatRelativeDate } from '@/utils/format';

interface Props {
  track: Track | null;
  onDismiss: () => void;
  onAddToPlaylist: (track: Track) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
  removeLabel?: string;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text variant="labelSmall" style={styles.detailLabel}>
        {label}
      </Text>
      <Text variant="bodySmall" style={styles.detailValue} selectable>
        {value}
      </Text>
    </View>
  );
}

export function TrackOptionsSheet({
  track,
  onDismiss,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  removeLabel = 'Remove from This Playlist',
}: Props) {
  const router = useRouter();
  const playNext = usePlayerStore((s) => s.playNext);
  const addToQueueEnd = usePlayerStore((s) => s.addToQueueEnd);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const deleteTracksFromDevice = useLibraryStore((s) => s.deleteTracksFromDevice);
  const pinnedTileIds = useSettingsStore((s) => s.settings.pinnedTileIds);
  const hiddenTileIds = useSettingsStore((s) => s.settings.hiddenTileIds);
  const togglePinTile = useSettingsStore((s) => s.togglePinTile);
  const toggleHideTile = useSettingsStore((s) => s.toggleHideTile);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [detailsTrack, setDetailsTrack] = useState<Track | null>(null);
  const [previewTrack, setPreviewTrack] = useState<Track | null>(null);

  if (!track && !editingTrack && !detailsTrack && !previewTrack) return null;

  const isPinned = !!track && pinnedTileIds.includes(track.id);
  const isHidden = !!track && hiddenTileIds.includes(track.id);

  return (
    <>
      <Portal>
        <Modal
          visible={!!track}
          onDismiss={onDismiss}
          contentContainerStyle={styles.sheet}>
          {track && (
            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
              <View style={styles.header}>
                <Pressable
                  onPress={() => {
                    const t = track;
                    onDismiss();
                    setPreviewTrack(t);
                  }}>
                  <AlbumArt
                    trackId={track.id}
                    contentUri={track.contentUri}
                    artworkUri={track.artworkUri}
                    size={52}
                    radius={10}
                  />
                </Pressable>
                <View style={styles.meta}>
                  <Text variant="titleMedium" numberOfLines={1} style={styles.title}>
                    {track.title}
                  </Text>
                  <Pressable
                    hitSlop={4}
                    onPress={() => {
                      const artist = track.artist;
                      onDismiss();
                      usePlayerStore.getState().setNowPlayingOpen(false);
                      router.push({
                        pathname: '/collection',
                        params: {
                          type: 'artist',
                          key: artist.toLowerCase(),
                          title: artist,
                        },
                      });
                    }}>
                    <Text variant="bodySmall" numberOfLines={1} style={styles.sub}>
                      {track.artist} • {track.album}
                    </Text>
                  </Pressable>
                  <Text variant="labelSmall" style={styles.stats}>
                    {formatDuration(track.durationMs)} • Played {track.playCount}×
                  </Text>
                </View>
              </View>

              <Divider style={styles.divider} />

              <List.Item
                title="Play Next"
                titleStyle={styles.itemTitle}
                left={(p) => <List.Icon {...p} icon="playlist-play" color={Colors.primaryBright} />}
                onPress={() => {
                  playNext(track);
                  onDismiss();
                }}
              />
              <List.Item
                title="Add to Queue"
                titleStyle={styles.itemTitle}
                left={(p) => <List.Icon {...p} icon="playlist-plus" color={Colors.textMuted} />}
                onPress={() => {
                  addToQueueEnd(track);
                  onDismiss();
                }}
              />
              <List.Item
                title={track.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                titleStyle={styles.itemTitle}
                left={(p) => (
                  <List.Icon
                    {...p}
                    icon={track.isFavorite ? 'heart-off-outline' : 'heart-outline'}
                    color={track.isFavorite ? Colors.primary : Colors.textMuted}
                  />
                )}
                onPress={() => {
                  void toggleFavorite(track.id);
                  onDismiss();
                }}
              />
              <List.Item
                title="Add to Playlist"
                titleStyle={styles.itemTitle}
                left={(p) => <List.Icon {...p} icon="folder-plus-outline" color={Colors.textMuted} />}
                onPress={() => {
                  const t = track;
                  onDismiss();
                  onAddToPlaylist(t);
                }}
              />
              <List.Item
                title={isPinned ? 'Unpin from Quick Picks' : 'Pin to Quick Picks'}
                description={isPinned ? 'Always shown on Home tile menu' : 'Keep this song on the Home tile menu'}
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => (
                  <List.Icon
                    {...p}
                    icon={isPinned ? 'pin-off-outline' : 'pin-outline'}
                    color={isPinned ? Colors.primaryBright : Colors.textMuted}
                  />
                )}
                onPress={() => {
                  void togglePinTile(track.id);
                  onDismiss();
                }}
              />
              <List.Item
                title={isHidden ? 'Show in Quick Picks Again' : 'Never Show in Quick Picks'}
                description={isHidden ? 'Allow this song in Home suggestions' : 'Hide from Home tile menu suggestions'}
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => (
                  <List.Icon
                    {...p}
                    icon={isHidden ? 'eye-outline' : 'eye-off-outline'}
                    color={isHidden ? Colors.primaryBright : Colors.textMuted}
                  />
                )}
                onPress={() => {
                  void toggleHideTile(track.id);
                  onDismiss();
                }}
              />

              <Divider style={styles.divider} />

              <List.Item
                title="Edit Song Info"
                description="Rename title, artist, album, year, or cover art"
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="pencil-outline" color={Colors.primaryBright} />}
                onPress={() => {
                  const t = track;
                  onDismiss();
                  setEditingTrack(t);
                }}
              />
              <List.Item
                title="Song Details"
                description="Codec, bitrate, file size, folder & play stats"
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="information-outline" color={Colors.textMuted} />}
                onPress={() => {
                  const t = track;
                  onDismiss();
                  setDetailsTrack(t);
                }}
              />

              <Divider style={styles.divider} />

              <List.Item
                title="View Artist"
                description={track.artist}
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="account-music-outline" color={Colors.textMuted} />}
                onPress={() => {
                  const artist = track.artist;
                  onDismiss();
                  usePlayerStore.getState().setNowPlayingOpen(false);
                  router.push({
                    pathname: '/collection',
                    params: {
                      type: 'artist',
                      key: artist.toLowerCase(),
                      title: artist,
                    },
                  });
                }}
              />
              <List.Item
                title="About Artist & Photos"
                description="Bio, stats & set custom artist photo online"
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="account-details-outline" color={Colors.primaryBright} />}
                onPress={() => {
                  const artist = track.artist;
                  onDismiss();
                  usePlayerStore.getState().setNowPlayingOpen(false);
                  router.push({
                    pathname: '/artist-info' as never,
                    params: { name: artist },
                  } as never);
                }}
              />
              <List.Item
                title="View Album"
                description={track.album}
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="album" color={Colors.textMuted} />}
                onPress={() => {
                  const album = track.album;
                  const artist = track.artist;
                  onDismiss();
                  usePlayerStore.getState().setNowPlayingOpen(false);
                  router.push({
                    pathname: '/collection',
                    params: {
                      type: 'album',
                      key: `${album.toLowerCase()}__${artist.toLowerCase()}`,
                      title: album,
                    },
                  });
                }}
              />
              <List.Item
                title="View in Library"
                description="Jump straight to this song in All Songs"
                titleStyle={styles.itemTitle}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="music-box-multiple-outline" color={Colors.primaryBright} />}
                onPress={() => {
                  const id = track.id;
                  onDismiss();
                  usePlayerStore.getState().setNowPlayingOpen(false);
                  router.push({
                    pathname: '/(tabs)/library',
                    params: { focusTrackId: id, _ts: String(Date.now()) },
                  });
                }}
              />

              {onRemoveFromPlaylist && (
                <>
                  <Divider style={styles.divider} />
                  <List.Item
                    title={removeLabel}
                    titleStyle={{ color: Colors.error }}
                    left={(p) => <List.Icon {...p} icon="playlist-remove" color={Colors.error} />}
                    onPress={() => {
                      const t = track;
                      onDismiss();
                      onRemoveFromPlaylist(t);
                    }}
                  />
                </>
              )}
              <Divider style={styles.divider} />
              <List.Item
                title="Delete from Device"
                description="Remove audio file from phone storage"
                titleStyle={{ color: Colors.error }}
                descriptionStyle={styles.itemDesc}
                left={(p) => <List.Icon {...p} icon="delete-outline" color={Colors.error} />}
                onPress={() => {
                  const t = track;
                  onDismiss();
                  void deleteTracksFromDevice([t]);
                }}
              />
            </ScrollView>
          )}
        </Modal>

        <Dialog
          visible={!!detailsTrack}
          onDismiss={() => setDetailsTrack(null)}
          style={styles.detailsDialog}>
          <Dialog.Title style={styles.detailsTitle}>Song Details</Dialog.Title>
          <Dialog.ScrollArea style={styles.detailsScrollArea}>
            {detailsTrack && (
              <ScrollView contentContainerStyle={styles.detailsContent}>
                <DetailRow label="Title" value={detailsTrack.title} />
                <DetailRow label="Artist" value={detailsTrack.artist} />
                <DetailRow label="Album" value={detailsTrack.album} />
                <DetailRow
                  label="Year / Track #"
                  value={`${detailsTrack.year > 0 ? detailsTrack.year : '—'} • Track ${detailsTrack.trackNumber > 0 ? detailsTrack.trackNumber : '—'}`}
                />
                <DetailRow label="Duration" value={formatDuration(detailsTrack.durationMs)} />
                <DetailRow
                  label="Format & Bitrate"
                  value={`${detailsTrack.format || 'Audio'} • ${detailsTrack.bitrateKbps > 0 ? `${detailsTrack.bitrateKbps} kbps` : 'Unknown bitrate'}`}
                />
                <DetailRow label="File Size" value={formatFileSize(detailsTrack.sizeBytes)} />
                <DetailRow
                  label="Play Stats"
                  value={`Played ${detailsTrack.playCount}× • Last: ${formatRelativeDate(detailsTrack.lastPlayedAt)}`}
                />
                <DetailRow label="Folder" value={detailsTrack.folderPath || detailsTrack.folderName || '—'} />
              </ScrollView>
            )}
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button
              textColor={Colors.primaryBright}
              onPress={() => {
                const t = detailsTrack;
                setDetailsTrack(null);
                if (t) setEditingTrack(t);
              }}>
              Edit Info
            </Button>
            <Button textColor={Colors.textMuted} onPress={() => setDetailsTrack(null)}>
              Close
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <EditTrackDialog track={editingTrack} onDismiss={() => setEditingTrack(null)} />
      <ArtworkPreviewModal
        visible={!!previewTrack}
        artworkUri={previewTrack?.artworkUri}
        title={previewTrack?.title}
        subtitle={previewTrack ? `${previewTrack.artist} • ${previewTrack.album}` : undefined}
        onDismiss={() => setPreviewTrack(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    maxHeight: '84%',
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  meta: {
    flex: 1,
    marginLeft: 12,
  },
  title: {
    color: Colors.text,
    fontWeight: '700',
  },
  sub: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  stats: {
    color: Colors.primaryBright,
    marginTop: 3,
  },
  divider: {
    backgroundColor: Colors.outlineVariant,
    marginVertical: 4,
  },
  itemTitle: {
    color: Colors.text,
    fontSize: 15,
  },
  itemDesc: {
    color: Colors.textSubtle,
    fontSize: 12,
  },
  detailsDialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  detailsTitle: {
    color: Colors.text,
    fontWeight: '700',
  },
  detailsScrollArea: {
    borderColor: Colors.outlineVariant,
    maxHeight: 360,
    paddingHorizontal: 0,
  },
  detailsContent: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    gap: 10,
  },
  detailRow: {
    gap: 2,
  },
  detailLabel: {
    color: Colors.primaryBright,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  detailValue: {
    color: Colors.text,
    lineHeight: 19,
  },
});
