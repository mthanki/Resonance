import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Dialog, IconButton, Menu, Portal, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaylistPickerDialog } from '@/components/PlaylistPickerDialog';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { getCustomPlaylistTracks, getSmartPlaylistTracks } from '@/db/database';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import type { SmartPlaylistId, Track } from '@/types/music';
import { formatTotalDuration } from '@/utils/format';

export default function PlaylistDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const smartPlaylists = useLibraryStore((s) => s.smartPlaylists);
  const customPlaylists = useLibraryStore((s) => s.customPlaylists);
  const libraryTracks = useLibraryStore((s) => s.tracks);
  const removeFromPlaylist = useLibraryStore((s) => s.removeFromPlaylist);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTracks = usePlayerStore((s) => s.playTracks);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const [tracks, setTracks] = useState<Track[]>([]);
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');

  const isSmart = typeof id === 'string' && id.startsWith('smart_');
  const smartMeta = isSmart ? smartPlaylists.find((p) => p.id === id) : undefined;
  const customMeta = !isSmart ? customPlaylists.find((p) => p.id === id) : undefined;

  const loadTracks = useCallback(async () => {
    if (!id) return;
    if (id.startsWith('smart_')) {
      setTracks(await getSmartPlaylistTracks(id as SmartPlaylistId));
    } else {
      setTracks(await getCustomPlaylistTracks(id));
    }
  }, [id]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks, libraryTracks]);

  const title = smartMeta?.title ?? customMeta?.name ?? 'Playlist';
  const subtitle = smartMeta?.subtitle ?? customMeta?.description ?? '';
  const accent = smartMeta?.accent ?? Colors.primary;
  const icon = smartMeta?.icon ?? (customMeta?.isAiPlaceholder ? 'shimmer' : 'playlist-music');
  const totalMs = tracks.reduce((sum, t) => sum + t.durationMs, 0);

  const openEditDialog = () => {
    if (!customMeta) return;
    setNameInput(customMeta.name);
    setDescInput(customMeta.description);
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    const trimmed = nameInput.trim();
    if (!customMeta || !trimmed) return;
    await renamePlaylist(customMeta.id, trimmed, descInput.trim());
    setEditOpen(false);
  };

  const openAiConversation = () => {
    if (!customMeta) return;
    router.push({
      pathname: '/ai-assistant',
      params: { playlistId: customMeta.id },
    } as never);
  };

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={[`${accent}44`, Colors.gradientMid, Colors.background]}
        locations={[0, 0.55, 1]}
        style={[styles.hero, { paddingTop: insets.top + 4 }]}>
        <View style={styles.navBar}>
          <IconButton icon="arrow-left" iconColor={Colors.text} onPress={() => router.back()} />
          {!isSmart && customMeta && (
            <Menu
              visible={headerMenuOpen}
              onDismiss={() => setHeaderMenuOpen(false)}
              contentStyle={styles.menuCard}
              anchor={
                <IconButton
                  icon="dots-vertical"
                  iconColor={Colors.text}
                  onPress={() => setHeaderMenuOpen(true)}
                />
              }>
              {customMeta.hasAiConversation && (
                <Menu.Item
                  title="AI Conversation"
                  titleStyle={{ color: Colors.text }}
                  leadingIcon="shimmer"
                  onPress={() => {
                    setHeaderMenuOpen(false);
                    openAiConversation();
                  }}
                />
              )}
              <Menu.Item
                title="Rename"
                titleStyle={{ color: Colors.text }}
                leadingIcon="pencil-outline"
                onPress={() => {
                  setHeaderMenuOpen(false);
                  openEditDialog();
                }}
              />
              <Menu.Item
                title="Delete"
                titleStyle={{ color: Colors.error }}
                leadingIcon="delete-outline"
                onPress={() => {
                  setHeaderMenuOpen(false);
                  void deletePlaylist(customMeta.id).then(() => router.back());
                }}
              />
            </Menu>
          )}
        </View>
        <View style={styles.heroBody}>
          <View style={[styles.badge, { backgroundColor: `${accent}26`, borderColor: `${accent}55` }]}>
            <MaterialCommunityIcons
              name={icon as keyof typeof MaterialCommunityIcons.glyphMap}
              size={34}
              color={accent}
            />
          </View>
          <View style={styles.heroMeta}>
            <Text variant="headlineSmall" numberOfLines={2} style={styles.title}>
              {title}
            </Text>
            {!!subtitle && (
              <Text variant="bodySmall" numberOfLines={2} style={styles.sub}>
                {subtitle}
              </Text>
            )}
            <Text variant="labelSmall" style={styles.stats}>
              {tracks.length} tracks • {formatTotalDuration(totalMs)}
              {isSmart ? ' • Auto-generated' : ''}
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

      {tracks.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons
            name={customMeta?.isAiPlaceholder ? 'shimmer' : 'music-note-outline'}
            size={44}
            color={customMeta?.isAiPlaceholder ? Colors.primaryBright : Colors.outline}
          />
          <Text variant="bodyLarge" style={styles.emptyTitle}>
            {customMeta?.isAiPlaceholder ? 'AI Draft Playlist' : 'No tracks here yet'}
          </Text>
          <Text variant="bodySmall" style={styles.emptySub}>
            {isSmart
              ? 'Keep listening offline and Resonance will populate this playlist automatically.'
              : customMeta?.hasAiConversation
                ? 'Resume the AI conversation to fill this playlist, or tap ⋮ to delete it.'
                : 'Tap the ⋮ menu on any song to add it to this playlist.'}
          </Text>
          {customMeta?.hasAiConversation && (
            <Button
              mode="contained"
              icon="shimmer"
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}
              style={styles.emptyActionBtn}
              onPress={openAiConversation}>
              Open AI Conversation
            </Button>
          )}
        </View>
      ) : (
        <FlashList
          data={tracks}
          keyExtractor={(item: Track) => item.id}
          contentContainerStyle={{ paddingBottom: currentTrackId ? 132 + insets.bottom : Math.max(insets.bottom, 28) }}
          renderItem={({ item, index }: { item: Track; index: number }) => (
            <TrackRow
              track={item}
              isCurrent={item.id === currentTrackId}
              isPlaying={isPlaying}
              autoScrollTitle
              subtitleExtra={
                id === 'smart_most_played' || id === 'smart_forgotten_favorites'
                  ? `${item.playCount} plays`
                  : item.album
              }
              onPress={() => playTracks(tracks, index)}
              onMorePress={() => setMenuTrack(item)}
            />
          )}
        />
      )}

      <TrackOptionsSheet
        track={menuTrack}
        onDismiss={() => setMenuTrack(null)}
        onAddToPlaylist={(t) => setPlaylistTrack(t)}
        onRemoveFromPlaylist={
          !isSmart && id
            ? (t) => {
                void removeFromPlaylist(id, t.id).then(() => loadTracks());
              }
            : undefined
        }
      />
      <PlaylistPickerDialog
        visible={!!playlistTrack}
        trackId={playlistTrack?.id ?? null}
        trackTitle={playlistTrack?.title}
        onDismiss={() => setPlaylistTrack(null)}
      />

      <Portal>
        <Dialog visible={editOpen} onDismiss={() => setEditOpen(false)} style={styles.dialog}>
          <Dialog.Title style={{ color: Colors.text }}>Edit Playlist</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              label="Playlist name"
              value={nameInput}
              onChangeText={setNameInput}
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <TextInput
              mode="outlined"
              label="Description (optional)"
              value={descInput}
              onChangeText={setDescInput}
              style={[styles.input, { marginTop: 10 }]}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setEditOpen(false)} textColor={Colors.textMuted}>
              Cancel
            </Button>
            <Button
              mode="contained"
              disabled={!nameInput.trim()}
              onPress={() => void handleSaveEdit()}
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}>
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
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
  },
  menuCard: {
    backgroundColor: Colors.surfaceHigh,
  },
  emptyActionBtn: {
    marginTop: 16,
    borderRadius: 14,
  },
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  input: {
    backgroundColor: Colors.surfaceLow,
  },
  heroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    marginTop: 4,
    gap: 16,
  },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  heroMeta: {
    flex: 1,
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
  },
  sub: {
    color: Colors.textMuted,
    marginTop: 3,
  },
  stats: {
    color: Colors.primaryBright,
    marginTop: 6,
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
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
  },
  emptyTitle: {
    color: Colors.textMuted,
    fontWeight: '700',
    marginTop: 12,
  },
  emptySub: {
    color: Colors.textSubtle,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
});
