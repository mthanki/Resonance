import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, List, Portal, Text, TextInput } from 'react-native-paper';
import { useLibraryStore } from '@/store/useLibraryStore';
import { Colors } from '@/theme/tokens';

interface Props {
  visible: boolean;
  trackId: string | null;
  /** Optional batch of track IDs (overrides single trackId when non-empty) */
  trackIds?: string[];
  trackTitle?: string;
  onDismiss: () => void;
  onAdded?: (playlistName: string, count: number) => void;
}

export function PlaylistPickerDialog({ visible, trackId, trackIds, trackTitle, onDismiss, onAdded }: Props) {
  const customPlaylists = useLibraryStore((s) => s.customPlaylists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addManyToPlaylist = useLibraryStore((s) => s.addManyToPlaylist);
  const [newName, setNewName] = useState('');

  const ids = trackIds && trackIds.length > 0 ? trackIds : trackId ? [trackId] : [];
  if (ids.length === 0) return null;

  const handleCreateAndAdd = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const pl = await createPlaylist(trimmed);
    await addManyToPlaylist(pl.id, ids);
    setNewName('');
    onAdded?.(pl.name, ids.length);
    onDismiss();
  };

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title style={styles.title}>Add to Playlist</Dialog.Title>
        <Dialog.Content>
          {trackTitle && (
            <Text variant="bodySmall" numberOfLines={1} style={styles.trackSub}>
              {trackTitle}
            </Text>
          )}
          <View style={styles.createRow}>
            <TextInput
              mode="outlined"
              placeholder="New playlist name"
              value={newName}
              onChangeText={setNewName}
              dense
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <Button
              mode="contained"
              onPress={() => void handleCreateAndAdd()}
              disabled={!newName.trim()}
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}>
              Add
            </Button>
          </View>
          <ScrollView style={styles.list}>
            {customPlaylists.length === 0 ? (
              <Text variant="bodySmall" style={styles.empty}>
                No custom playlists yet. Create one above!
              </Text>
            ) : (
              customPlaylists.map((pl) => (
                <List.Item
                  key={pl.id}
                  title={pl.name}
                  description={`${pl.trackCount} tracks`}
                  titleStyle={styles.plTitle}
                  descriptionStyle={styles.plSub}
                  left={(props) => <List.Icon {...props} icon="playlist-music" color={Colors.primaryBright} />}
                  onPress={async () => {
                    await addManyToPlaylist(pl.id, ids);
                    onAdded?.(pl.name, ids.length);
                    onDismiss();
                  }}
                />
              ))
            )}
          </ScrollView>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} textColor={Colors.textMuted}>
            Cancel
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  title: {
    color: Colors.text,
  },
  trackSub: {
    color: Colors.textMuted,
    marginBottom: 12,
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  input: {
    flex: 1,
    backgroundColor: Colors.surfaceLow,
  },
  list: {
    maxHeight: 220,
  },
  empty: {
    color: Colors.textSubtle,
    textAlign: 'center',
    paddingVertical: 16,
  },
  plTitle: {
    color: Colors.text,
  },
  plSub: {
    color: Colors.textMuted,
  },
});
