import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaylistPickerDialog } from '@/components/PlaylistPickerDialog';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { searchTracks } from '@/db/database';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useUiStore } from '@/store/useUiStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTracks = usePlayerStore((s) => s.playTracks);
  const searchFocusTick = useUiStore((s) => s.searchFocusTick);
  const searchRef = useRef<any>(null);

  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const [results, setResults] = useState<Track[]>([]);
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);

  useEffect(() => {
    if (searchFocusTick === 0) return;
    const t = setTimeout(() => {
      searchRef.current?.focus();
      if (query.length > 0) {
        setSelection({ start: 0, end: query.length });
        setTimeout(() => setSelection(undefined), 120);
      }
    }, 60);
    return () => clearTimeout(t);
  }, [searchFocusTick]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void searchTracks(trimmed).then(setResults);
    }, 120);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text variant="headlineSmall" style={styles.title}>
          Search
        </Text>
        <Searchbar
          ref={searchRef}
          placeholder="Songs, artists, albums, folders..."
          value={query}
          onChangeText={(txt) => {
            setSelection(undefined);
            setQuery(txt);
          }}
          selectTextOnFocus
          selection={selection}
          style={styles.searchbar}
          inputStyle={styles.input}
          placeholderTextColor={Colors.textSubtle}
          iconColor={Colors.primaryBright}
        />
      </View>

      {!query.trim() ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="magnify" size={52} color={Colors.outline} />
          <Text variant="bodyLarge" style={styles.emptyTitle}>
            Instant Offline Search
          </Text>
          <Text variant="bodySmall" style={styles.emptySub}>
            Type a track title, artist, album, or folder name to search your local library.
          </Text>
        </View>
      ) : results.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="music-note-off" size={48} color={Colors.outline} />
          <Text variant="bodyLarge" style={styles.emptyTitle}>
            No matches for &ldquo;{query.trim()}&rdquo;
          </Text>
        </View>
      ) : (
        <FlashList
          data={results}
          keyExtractor={(item: Track) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: currentTrackId ? 210 + insets.bottom : 124 + insets.bottom }}
          renderItem={({ item, index }: { item: Track; index: number }) => (
            <TrackRow
              track={item}
              isCurrent={item.id === currentTrackId}
              isPlaying={isPlaying}
              subtitleExtra={item.album}
              onPress={() => playTracks(results, index)}
              onMorePress={() => setMenuTrack(item)}
            />
          )}
        />
      )}

      <TrackOptionsSheet
        track={menuTrack}
        onDismiss={() => setMenuTrack(null)}
        onAddToPlaylist={(t) => setPlaylistTrack(t)}
      />
      <PlaylistPickerDialog
        visible={!!playlistTrack}
        trackId={playlistTrack?.id ?? null}
        trackTitle={playlistTrack?.title}
        onDismiss={() => setPlaylistTrack(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
    marginBottom: 10,
  },
  searchbar: {
    backgroundColor: Colors.surfaceHigh,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  input: {
    color: Colors.text,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingBottom: 60,
  },
  emptyTitle: {
    color: Colors.textMuted,
    marginTop: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    color: Colors.textSubtle,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 20,
  },
});
