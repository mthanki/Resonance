import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Button, Dialog, FAB, IconButton, Menu, Portal, Text, TextInput, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import type { CustomPlaylist } from '@/types/music';
import { formatTotalDuration } from '@/utils/format';
import { TAB_BAR_HEIGHT } from './_layout';

const MINI_PLAYER_HEIGHT = 64;

export default function PlaylistsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const smartPlaylists = useLibraryStore((s) => s.smartPlaylists);
  const customPlaylists = useLibraryStore((s) => s.customPlaylists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const tabBarTotalH = TAB_BAR_HEIGHT + Math.max(insets.bottom, 10);
  const fabBottom = currentTrackId ? tabBarTotalH + MINI_PLAYER_HEIGHT + 16 : tabBarTotalH + 16;

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CustomPlaylist | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setNameInput('');
    setDescInput('');
    setCreateOpen(true);
  };

  const openEdit = (pl: CustomPlaylist) => {
    setEditing(pl);
    setNameInput(pl.name);
    setDescInput(pl.description);
    setCreateOpen(true);
  };

  const handleSave = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    if (editing) {
      await renamePlaylist(editing.id, trimmed, descInput.trim());
    } else {
      await createPlaylist(trimmed, descInput.trim());
    }
    setCreateOpen(false);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text variant="headlineSmall" style={styles.title}>
          Playlists
        </Text>
        <TouchableRipple
          borderless
          onPress={() => router.push('/ai-assistant' as never)}
          style={styles.aiPill}
          rippleColor="rgba(255, 68, 68, 0.25)">
          <View style={styles.aiPillInner}>
            <MaterialCommunityIcons name="shimmer" size={16} color={Colors.primaryBright} />
            <Text style={styles.aiPillText}>AI Mix</Text>
          </View>
        </TouchableRipple>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: fabBottom + 84 }}
        showsVerticalScrollIndicator={false}>
        <Text variant="titleMedium" style={styles.sectionTitle}>
          Auto-Generated Smart Playlists
        </Text>
        <Text variant="bodySmall" style={styles.sectionSub}>
          Updated live from your listening stats — stays 100% offline.
        </Text>

        <View style={styles.grid}>
          {smartPlaylists.map((pl) => (
            <TouchableRipple
              key={pl.id}
              onPress={() => router.push(`/playlist/${pl.id}`)}
              style={styles.smartCard}
              rippleColor="rgba(76, 155, 255, 0.18)">
              <View style={styles.smartCardInner}>
                <View style={[styles.iconBox, { backgroundColor: `${pl.accent}22` }]}>
                  <MaterialCommunityIcons
                    name={pl.icon as keyof typeof MaterialCommunityIcons.glyphMap}
                    size={24}
                    color={pl.accent}
                  />
                </View>
                <Text variant="titleSmall" numberOfLines={1} style={styles.smartTitle}>
                  {pl.title}
                </Text>
                <Text variant="labelSmall" numberOfLines={1} style={styles.smartSub}>
                  {pl.subtitle}
                </Text>
                <Text variant="labelMedium" style={[styles.smartCount, { color: pl.accent }]}>
                  {pl.trackCount} tracks
                </Text>
              </View>
            </TouchableRipple>
          ))}
        </View>

        <View style={styles.customHeader}>
          <Text variant="titleMedium" style={styles.sectionTitle}>
            Your Playlists
          </Text>
          <Text variant="labelSmall" style={styles.countText}>
            {customPlaylists.length} total
          </Text>
        </View>

        {customPlaylists.length === 0 ? (
          <View style={styles.emptyCustom}>
            <MaterialCommunityIcons name="playlist-plus" size={38} color={Colors.textSubtle} />
            <Text variant="bodyMedium" style={styles.emptyText}>
              Create custom playlists to organize your favorite moods and albums.
            </Text>
            <Button
              mode="outlined"
              onPress={openCreate}
              textColor={Colors.primaryBright}
              style={styles.emptyBtn}>
              Create Playlist
            </Button>
          </View>
        ) : (
          customPlaylists.map((pl) => (
            <TouchableRipple
              key={pl.id}
              onPress={() => router.push(`/playlist/${pl.id}`)}
              style={styles.customRow}>
              <View style={styles.customInner}>
                <View style={styles.customIcon}>
                  <MaterialCommunityIcons name="playlist-music" size={26} color={Colors.primaryBright} />
                </View>
                <View style={styles.customMeta}>
                  <Text variant="bodyLarge" numberOfLines={1} style={styles.customTitle}>
                    {pl.name}
                  </Text>
                  <Text variant="bodySmall" numberOfLines={1} style={styles.customSub}>
                    {pl.trackCount} tracks • {formatTotalDuration(pl.totalDurationMs)}
                    {pl.description ? ` • ${pl.description}` : ''}
                  </Text>
                </View>
                <Menu
                  visible={menuId === pl.id}
                  onDismiss={() => setMenuId(null)}
                  contentStyle={styles.menuCard}
                  anchor={
                    <IconButton
                      icon="dots-vertical"
                      iconColor={Colors.textMuted}
                      onPress={() => setMenuId(pl.id)}
                    />
                  }>
                  <Menu.Item
                    title="Rename"
                    titleStyle={{ color: Colors.text }}
                    leadingIcon="pencil-outline"
                    onPress={() => {
                      setMenuId(null);
                      openEdit(pl);
                    }}
                  />
                  <Menu.Item
                    title="Delete"
                    titleStyle={{ color: Colors.error }}
                    leadingIcon="delete-outline"
                    onPress={() => {
                      setMenuId(null);
                      void deletePlaylist(pl.id);
                    }}
                  />
                </Menu>
              </View>
            </TouchableRipple>
          ))
        )}
      </ScrollView>

      <FAB
        icon="plus"
        label="New"
        color={Colors.onPrimary}
        style={[styles.fab, { bottom: fabBottom }]}
        onPress={openCreate}
      />

      <Portal>
        <Dialog visible={createOpen} onDismiss={() => setCreateOpen(false)} style={styles.dialog}>
          <Dialog.Title style={{ color: Colors.text }}>
            {editing ? 'Edit Playlist' : 'New Playlist'}
          </Dialog.Title>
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
            <Button onPress={() => setCreateOpen(false)} textColor={Colors.textMuted}>
              Cancel
            </Button>
            <Button
              mode="contained"
              disabled={!nameInput.trim()}
              onPress={() => void handleSave()}
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}>
              {editing ? 'Save' : 'Create'}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
  },
  aiPill: {
    borderRadius: 20,
    backgroundColor: 'rgba(229, 9, 20, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 77, 0.35)',
    overflow: 'hidden',
  },
  aiPillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  aiPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  sectionTitle: {
    color: Colors.text,
    fontWeight: '800',
    paddingHorizontal: 18,
    marginTop: 8,
  },
  sectionSub: {
    color: Colors.textMuted,
    paddingHorizontal: 18,
    marginTop: 2,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    gap: 10,
  },
  smartCard: {
    width: '48.3%',
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    overflow: 'hidden',
  },
  smartCardInner: {
    padding: 14,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  smartTitle: {
    color: Colors.text,
    fontWeight: '700',
  },
  smartSub: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  smartCount: {
    marginTop: 8,
    fontWeight: '700',
  },
  customHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 18,
    marginTop: 22,
    marginBottom: 8,
  },
  countText: {
    color: Colors.textMuted,
  },
  emptyCustom: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 28,
    marginHorizontal: 16,
    backgroundColor: Colors.surfaceLow,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  emptyText: {
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 20,
  },
  emptyBtn: {
    marginTop: 14,
    borderColor: Colors.primary,
  },
  customRow: {
    marginHorizontal: 12,
    marginVertical: 2,
    borderRadius: 14,
  },
  customInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 2,
  },
  customIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customMeta: {
    flex: 1,
    marginLeft: 12,
  },
  customTitle: {
    color: Colors.text,
    fontWeight: '600',
  },
  customSub: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  menuCard: {
    backgroundColor: Colors.surfaceHigh,
  },
  fab: {
    position: 'absolute',
    right: 18,
    backgroundColor: Colors.primary,
    borderRadius: 16,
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
});
