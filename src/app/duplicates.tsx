import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Button, Checkbox, Chip, Divider, IconButton, Snackbar, Text, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';
import { formatDuration, formatFileSize } from '@/utils/format';

function normalizeKey(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/\([^)]*(official|audio|video|lyrics|hd|hq|remaster|feat)[^)]*\)/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface DuplicateGroup {
  key: string;
  title: string;
  artist: string;
  tracks: Track[];
  keepId: string;
}

function qualityScore(t: Track): number {
  const fmtBonus = t.format === 'FLAC' || t.format === 'WAV' ? 10000 : t.format === 'M4A' || t.format === 'AAC' ? 500 : 0;
  return fmtBonus + t.bitrateKbps * 4 + t.sizeBytes / 100_000 + t.playCount * 2;
}

export default function DuplicatesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tracks = useLibraryStore((s) => s.tracks);
  const deleteTracksFromDevice = useLibraryStore((s) => s.deleteTracksFromDevice);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const [deleting, setDeleting] = useState(false);
  const [snackMsg, setSnackMsg] = useState<string | null>(null);

  const groups = useMemo<DuplicateGroup[]>(() => {
    const byExact = new Map<string, Track[]>();
    for (const t of tracks) {
      const nt = normalizeKey(t.title);
      if (!nt) continue;
      const na = normalizeKey(t.artist);
      const durBucket = Math.round(t.durationMs / 3000); // ±1.5-3s match
      const key = na && na !== 'unknown artist' ? `${nt}__${na}` : `${nt}__d${durBucket}`;
      const list = byExact.get(key) ?? [];
      list.push(t);
      byExact.set(key, list);
    }

    const result: DuplicateGroup[] = [];
    for (const [key, list] of byExact.entries()) {
      if (list.length < 2) continue;
      const sorted = [...list].sort((a, b) => qualityScore(b) - qualityScore(a));
      result.push({
        key,
        title: sorted[0].title,
        artist: sorted[0].artist,
        tracks: sorted,
        keepId: sorted[0].id,
      });
    }
    return result.sort((a, b) => b.tracks.length - a.tracks.length || a.title.localeCompare(b.title));
  }, [tracks]);

  // Pre-select all lower-quality duplicate copies (keeping the best copy safe by default!)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const g of groups) {
      for (const t of g.tracks) {
        if (t.id !== g.keepId) init.add(t.id);
      }
    }
    return init;
  });

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectRecommended = () => {
    const next = new Set<string>();
    for (const g of groups) {
      for (const t of g.tracks) {
        if (t.id !== g.keepId) next.add(t.id);
      }
    }
    setSelectedIds(next);
  };

  const selectedTracks = useMemo(
    () => tracks.filter((t) => selectedIds.has(t.id)),
    [tracks, selectedIds]
  );

  const selectedBytes = useMemo(
    () => selectedTracks.reduce((sum, t) => sum + t.sizeBytes, 0),
    [selectedTracks]
  );

  const handleDeleteSelected = async () => {
    if (selectedTracks.length === 0 || deleting) return;
    setDeleting(true);
    try {
      const ok = await deleteTracksFromDevice(selectedTracks);
      if (ok) {
        setSnackMsg(`Deleted ${selectedTracks.length} duplicate files (${formatFileSize(selectedBytes)} freed)`);
        setSelectedIds(new Set());
      } else {
        setSnackMsg('Deletion cancelled');
      }
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Failed to delete files');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <View style={styles.headerMeta}>
          <Text variant="titleLarge" style={styles.title}>
            Duplicate Finder
          </Text>
          <Text variant="labelSmall" style={styles.sub}>
            {groups.length} duplicate {groups.length === 1 ? 'group' : 'groups'} found
          </Text>
        </View>
        {groups.length > 0 && (
          <Button compact mode="text" textColor={Colors.primaryBright} onPress={handleSelectRecommended}>
            Auto-Pick
          </Button>
        )}
      </View>

      {groups.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="check-decagram" size={56} color="#2BA640" />
          <Text variant="titleMedium" style={styles.emptyTitle}>
            Library is squeaky clean!
          </Text>
          <Text variant="bodySmall" style={styles.emptySub}>
            No duplicate songs were detected across your device storage.
          </Text>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ paddingBottom: currentTrackId ? 210 + insets.bottom : 120 + insets.bottom }}>
            {groups.map((g) => (
              <View key={g.key} style={styles.groupCard}>
                <View style={styles.groupHeader}>
                  <Text variant="titleSmall" numberOfLines={1} style={styles.groupTitle}>
                    {g.title}
                  </Text>
                  <Text variant="labelSmall" style={styles.groupArtist}>
                    {g.artist} • {g.tracks.length} copies
                  </Text>
                </View>
                <Divider style={styles.divider} />
                {g.tracks.map((t) => {
                  const isKeep = t.id === g.keepId;
                  const checked = selectedIds.has(t.id);
                  return (
                    <TouchableRipple
                      key={t.id}
                      onPress={() => toggleId(t.id)}
                      style={[styles.trackRow, checked && styles.trackRowSelected]}>
                      <View style={styles.trackInner}>
                        <Checkbox
                          status={checked ? 'checked' : 'unchecked'}
                          color={Colors.primary}
                          uncheckedColor={Colors.textSubtle}
                          onPress={() => toggleId(t.id)}
                        />
                        <AlbumArt
                          trackId={t.id}
                          contentUri={t.contentUri}
                          artworkUri={t.artworkUri}
                          size={44}
                          radius={8}
                        />
                        <View style={styles.trackMeta}>
                          <View style={styles.badgeLine}>
                            <Text variant="bodySmall" numberOfLines={1} style={styles.trackFolder}>
                              {t.folderName || 'Storage'}
                            </Text>
                            {isKeep && (
                              <Chip compact style={styles.keepChip} textStyle={styles.keepText}>
                                Best copy
                              </Chip>
                            )}
                          </View>
                          <Text variant="labelSmall" style={styles.trackStats}>
                            {t.format} • {t.bitrateKbps > 0 ? `${t.bitrateKbps} kbps` : '—'} • {formatFileSize(t.sizeBytes)} • {formatDuration(t.durationMs)}
                          </Text>
                        </View>
                      </View>
                    </TouchableRipple>
                  );
                })}
              </View>
            ))}
          </ScrollView>

          <View
            style={[
              styles.bottomBar,
              { bottom: currentTrackId ? 76 + Math.max(insets.bottom, 10) : Math.max(insets.bottom, 12) },
            ]}>
            <View style={{ flex: 1 }}>
              <Text variant="labelLarge" style={{ color: '#FFFFFF', fontWeight: '700' }}>
                {selectedTracks.length} selected
              </Text>
              <Text variant="labelSmall" style={{ color: '#AAAAAA' }}>
                Free ~{formatFileSize(selectedBytes)}
              </Text>
            </View>
            <Button
              mode="contained"
              icon="delete-outline"
              loading={deleting}
              disabled={selectedTracks.length === 0 || deleting}
              buttonColor={Colors.primary}
              textColor="#FFFFFF"
              onPress={() => void handleDeleteSelected()}
              style={styles.deleteBtn}>
              Delete
            </Button>
          </View>
        </>
      )}

      <Snackbar
        visible={!!snackMsg}
        onDismiss={() => setSnackMsg(null)}
        duration={2800}
        style={{ backgroundColor: Colors.surfaceHigh }}>
        <Text style={{ color: '#FFFFFF' }}>{snackMsg}</Text>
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
  headerMeta: {
    flex: 1,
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
    paddingHorizontal: 32,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
    marginTop: 14,
  },
  emptySub: {
    color: '#9E9E9E',
    marginTop: 6,
    textAlign: 'center',
  },
  groupCard: {
    marginHorizontal: 14,
    marginVertical: 7,
    backgroundColor: '#121212',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#222222',
    overflow: 'hidden',
  },
  groupHeader: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
  groupTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  groupArtist: {
    color: '#9E9E9E',
    marginTop: 2,
  },
  divider: {
    backgroundColor: '#222222',
  },
  trackRow: {
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  trackRowSelected: {
    backgroundColor: 'rgba(255, 0, 51, 0.14)',
  },
  trackInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trackMeta: {
    flex: 1,
  },
  badgeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trackFolder: {
    color: '#FFFFFF',
    fontWeight: '600',
    flexShrink: 1,
  },
  keepChip: {
    height: 22,
    backgroundColor: 'rgba(43, 166, 64, 0.2)',
  },
  keepText: {
    color: '#4ADE80',
    fontSize: 10,
    marginVertical: 0,
  },
  trackStats: {
    color: '#9E9E9E',
    marginTop: 2,
  },
  bottomBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1C1C1C',
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#303030',
    elevation: 10,
  },
  deleteBtn: {
    borderRadius: 14,
  },
});
