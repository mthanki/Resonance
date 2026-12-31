import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  Button,
  Checkbox,
  IconButton,
  Menu,
  Searchbar,
  SegmentedButtons,
  Snackbar,
  Text,
  TouchableRipple,
} from 'react-native-paper';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { AlphabetRail } from '@/components/AlphabetRail';
import { ArtworkPreviewModal } from '@/components/ArtworkPreviewModal';
import { EmptyLibraryView } from '@/components/EmptyLibraryView';
import { PlaylistPickerDialog } from '@/components/PlaylistPickerDialog';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { TrackRow } from '@/components/TrackRow';
import { sortTracks, useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUiStore } from '@/store/useUiStore';
import { Colors } from '@/theme/tokens';
import type { AlbumSummary, ArtistSummary, FolderSummary, Track, TrackSortKey } from '@/types/music';
import { formatTotalDuration } from '@/utils/format';

type TabMode = 'songs' | 'albums' | 'artists' | 'folders';
const SEARCH_BAR_H = 52;
const CONTROLS_H = 88;
const STICKY_HEADER_PAD = SEARCH_BAR_H + CONTROLS_H;
const SCROLL_HIDE_THRESHOLD = 56;
const SCROLL_TOGGLE_COOLDOWN_MS = 280;
const TAB_ORDER: TabMode[] = ['songs', 'albums', 'artists', 'folders'];

const SORT_OPTIONS: Array<{ key: TrackSortKey; label: string }> = [
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'dateAdded', label: 'Date Added' },
  { key: 'duration', label: 'Duration' },
  { key: 'playCount', label: 'Most Played' },
];

function getFirstLetter(text: string): string {
  const ch = (text || '').trim().charAt(0).toUpperCase();
  return ch >= 'A' && ch <= 'Z' ? ch : '#';
}

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { focusTrackId, _ts } = useLocalSearchParams<{ focusTrackId?: string; _ts?: string }>();

  const songsListRef = useRef<FlashListRef<Track>>(null);
  const albumsListRef = useRef<FlashListRef<AlbumSummary>>(null);
  const artistsListRef = useRef<FlashListRef<ArtistSummary>>(null);
  const foldersListRef = useRef<FlashListRef<FolderSummary>>(null);

  const tracks = useLibraryStore((s) => s.tracks);
  const albums = useLibraryStore((s) => s.albums);
  const artists = useLibraryStore((s) => s.artists);
  const artistImageMap = useLibraryStore((s) => s.artistImageMap);
  const folders = useLibraryStore((s) => s.folders);
  const scanSource = useLibraryStore((s) => s.scanSource);
  const scanAllStorage = useLibraryStore((s) => s.scanAllStorage);
  const deleteTracksFromDevice = useLibraryStore((s) => s.deleteTracksFromDevice);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTracks = usePlayerStore((s) => s.playTracks);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const sortKey = useSettingsStore((s) => s.settings.sortKey);
  const sortDesc = useSettingsStore((s) => s.settings.sortDesc);
  const setSort = useSettingsStore((s) => s.setSort);

  const [tab, setTab] = useState<TabMode>('songs');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [batchPlaylistIds, setBatchPlaylistIds] = useState<string[] | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [previewArt, setPreviewArt] = useState<{ uri?: string | null; title: string; sub?: string } | null>(null);
  const lastScrollY = useRef(0);
  const scrollAccumRef = useRef(0);
  const scrollDirRef = useRef<'up' | 'down' | null>(null);
  const chromeHiddenRef = useRef(false);
  const lastToggleAtRef = useRef(0);
  const chromeProgress = useSharedValue(0); // 0 = visible, 1 = search hidden
  const setTabBarHidden = useUiStore((s) => s.setTabBarHidden);
  const tabAnimX = useSharedValue(0);
  const tabAnimOpacity = useSharedValue(1);

  const tabContentStyle = useAnimatedStyle(() => ({
    opacity: tabAnimOpacity.value,
    transform: [{ translateX: tabAnimX.value }],
  }));

  const stickyHeaderStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -chromeProgress.value * SEARCH_BAR_H }],
  }));

  const searchBarAnimStyle = useAnimatedStyle(() => ({
    opacity: 1 - chromeProgress.value,
  }));

  // Multi-select state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedSongIds, setSelectedSongIds] = useState<Set<string>>(new Set());
  const [selectedAlbumKeys, setSelectedAlbumKeys] = useState<Set<string>>(new Set());
  const [selectedArtistKeys, setSelectedArtistKeys] = useState<Set<string>>(new Set());
  const [deletingBatch, setDeletingBatch] = useState(false);

  const setChromeHiddenState = useCallback(
    (hidden: boolean) => {
      if (chromeHiddenRef.current === hidden) return;
      chromeHiddenRef.current = hidden;
      lastToggleAtRef.current = Date.now();
      scrollAccumRef.current = 0;
      chromeProgress.value = withTiming(hidden ? 1 : 0, {
        duration: 220,
        easing: Easing.out(Easing.cubic),
      });
      setTabBarHidden(hidden);
    },
    [chromeProgress, setTabBarHidden]
  );

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const dy = y - lastScrollY.current;
      lastScrollY.current = y;

      if (y <= 24) {
        scrollAccumRef.current = 0;
        scrollDirRef.current = null;
        if (chromeHiddenRef.current) {
          setChromeHiddenState(false);
        }
        return;
      }

      // Ignore tiny jitter
      if (Math.abs(dy) < 1) return;

      const dir = dy > 0 ? 'down' : 'up';
      if (dir !== scrollDirRef.current) {
        scrollDirRef.current = dir;
        scrollAccumRef.current = 0;
      }
      scrollAccumRef.current += dy;

      const now = Date.now();
      if (now - lastToggleAtRef.current < SCROLL_TOGGLE_COOLDOWN_MS) return;

      if (scrollAccumRef.current > SCROLL_HIDE_THRESHOLD && y > 80 && !chromeHiddenRef.current) {
        setChromeHiddenState(true);
      } else if (scrollAccumRef.current < -SCROLL_HIDE_THRESHOLD && chromeHiddenRef.current) {
        setChromeHiddenState(false);
      }
    },
    [setChromeHiddenState]
  );

  // Reset hidden chrome & tab bar whenever Library loses focus (tab switch or pushing a playlist/detail route)
  useFocusEffect(
    useCallback(() => {
      return () => {
        setChromeHiddenState(false);
      };
    }, [setChromeHiddenState])
  );

  // Cleanup when leaving Library screen
  useEffect(() => {
    return () => setTabBarHidden(false);
  }, [setTabBarHidden]);

  const q = searchQuery.trim().toLowerCase();

  const sortedTracks = useMemo(() => {
    const base = sortTracks(tracks, sortKey, sortDesc);
    if (!q) return base;
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.folderName.toLowerCase().includes(q)
    );
  }, [tracks, sortKey, sortDesc, q]);

  const filteredAlbums = useMemo(() => {
    if (!q) return albums;
    return albums.filter(
      (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );
  }, [albums, q]);

  const filteredArtists = useMemo(() => {
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, q]);

  const filteredFolders = useMemo(() => {
    if (!q) return folders;
    return folders.filter(
      (f) => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)
    );
  }, [folders, q]);

  // Extra bottom padding so the last row clears the floating tab bar + mini player
  const listBottomPad = currentTrackId ? 210 + insets.bottom : 124 + insets.bottom;
  const railBottomOffset = currentTrackId ? 192 + insets.bottom : 108 + insets.bottom;

  useEffect(() => {
    if (!focusTrackId) return;
    setTab('songs');
    setSearchQuery('');
    setSelectMode(false);
    setHighlightedId(focusTrackId);
    const fullSorted = sortTracks(tracks, sortKey, sortDesc);
    const idx = fullSorted.findIndex((t) => t.id === focusTrackId);
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    if (idx >= 0) {
      scrollTimer = setTimeout(() => {
        songsListRef.current?.scrollToIndex({
          index: idx,
          animated: true,
          viewPosition: 0.35,
        });
      }, 180);
    }
    const clearTimer = setTimeout(
      () => setHighlightedId((curr) => (curr === focusTrackId ? null : curr)),
      2600
    );
    return () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [focusTrackId, _ts, tracks, sortKey, sortDesc]);

  // Exit selection when switching tabs so selections stay unambiguous
  const handleTabChange = useCallback((next: TabMode) => {
    const dir = TAB_ORDER.indexOf(next) >= TAB_ORDER.indexOf(tab) ? 1 : -1;
    setTab(next);
    setSelectMode(false);
    setSelectedSongIds(new Set());
    setSelectedAlbumKeys(new Set());
    setSelectedArtistKeys(new Set());
    setChromeHiddenState(false);
    lastScrollY.current = 0;
    scrollAccumRef.current = 0;
    scrollDirRef.current = null;
    tabAnimX.value = dir * 36;
    tabAnimOpacity.value = 0.22;
    tabAnimX.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    tabAnimOpacity.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.quad) });
  }, [tab, setChromeHiddenState, tabAnimX, tabAnimOpacity]);

  const stepTab = useCallback(
    (delta: number) => {
      const idx = TAB_ORDER.indexOf(tab);
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < TAB_ORDER.length) {
        handleTabChange(TAB_ORDER[nextIdx]);
      }
    },
    [tab, handleTabChange]
  );

  // Horizontal swipe gesture tracks finger 1:1 in real time at 120Hz before snapping tab
  const swipeTabGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-18, 18])
        .failOffsetY([-22, 22])
        .onUpdate((e) => {
          const idx = TAB_ORDER.indexOf(tab);
          const atStart = idx === 0 && e.translationX > 0;
          const atEnd = idx === TAB_ORDER.length - 1 && e.translationX < 0;
          const resistance = atStart || atEnd ? 0.18 : 0.72;
          tabAnimX.value = e.translationX * resistance;
          tabAnimOpacity.value = Math.max(0.45, 1 - Math.abs(e.translationX) / 480);
        })
        .onEnd((e) => {
          const idx = TAB_ORDER.indexOf(tab);
          const canNext = idx < TAB_ORDER.length - 1;
          const canPrev = idx > 0;
          if ((e.translationX < -48 || e.velocityX < -480) && canNext) {
            runOnJS(stepTab)(1);
          } else if ((e.translationX > 48 || e.velocityX > 480) && canPrev) {
            runOnJS(stepTab)(-1);
          } else {
            tabAnimX.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) });
            tabAnimOpacity.value = withTiming(1, { duration: 160 });
          }
        }),
    [tab, stepTab, tabAnimX, tabAnimOpacity]
  );

  // Letter maps for A-Z fast scroller on ALL tabs
  const { availableLetters, letterIndexMap } = useMemo(() => {
    const avail = new Set<string>();
    const map = new Map<string, number>();
    if (tab === 'songs') {
      sortedTracks.forEach((t, idx) => {
        const key = sortKey === 'artist' ? t.artist : t.title;
        const l = getFirstLetter(key);
        avail.add(l);
        if (!map.has(l)) map.set(l, idx);
      });
    } else if (tab === 'albums') {
      filteredAlbums.forEach((a, idx) => {
        const l = getFirstLetter(a.title);
        avail.add(l);
        if (!map.has(l)) map.set(l, idx);
      });
    } else if (tab === 'artists') {
      filteredArtists.forEach((a, idx) => {
        const l = getFirstLetter(a.name);
        avail.add(l);
        if (!map.has(l)) map.set(l, idx);
      });
    } else {
      filteredFolders.forEach((f, idx) => {
        const l = getFirstLetter(f.name);
        avail.add(l);
        if (!map.has(l)) map.set(l, idx);
      });
    }
    return { availableLetters: avail, letterIndexMap: map };
  }, [tab, sortedTracks, filteredAlbums, filteredArtists, filteredFolders, sortKey]);

  const handleJumpLetter = useCallback(
    (letter: string) => {
      const idx = letterIndexMap.get(letter);
      if (idx === undefined) return;
      if (tab === 'songs') songsListRef.current?.scrollToIndex({ index: idx, animated: false });
      else if (tab === 'albums') albumsListRef.current?.scrollToIndex({ index: idx, animated: false });
      else if (tab === 'artists') artistsListRef.current?.scrollToIndex({ index: idx, animated: false });
      else foldersListRef.current?.scrollToIndex({ index: idx, animated: false });
    },
    [tab, letterIndexMap]
  );

  const toggleSongSelection = useCallback((id: string) => {
    setSelectedSongIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAlbumSelection = useCallback((key: string) => {
    setSelectedAlbumKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleArtistSelection = useCallback((key: string) => {
    setSelectedArtistKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const selectedCount =
    tab === 'songs'
      ? selectedSongIds.size
      : tab === 'albums'
      ? selectedAlbumKeys.size
      : tab === 'artists'
      ? selectedArtistKeys.size
      : 0;

  const visibleCount =
    tab === 'songs'
      ? sortedTracks.length
      : tab === 'albums'
      ? filteredAlbums.length
      : tab === 'artists'
      ? filteredArtists.length
      : filteredFolders.length;

  const allSelected = visibleCount > 0 && selectedCount >= visibleCount;

  const handleToggleSelectAll = () => {
    if (tab === 'songs') {
      setSelectedSongIds(allSelected ? new Set() : new Set(sortedTracks.map((t) => t.id)));
    } else if (tab === 'albums') {
      setSelectedAlbumKeys(allSelected ? new Set() : new Set(filteredAlbums.map((a) => a.key)));
    } else if (tab === 'artists') {
      setSelectedArtistKeys(allSelected ? new Set() : new Set(filteredArtists.map((a) => a.key)));
    }
  };

  const getSelectedTracks = useCallback((): Track[] => {
    if (tab === 'songs') {
      return tracks.filter((t) => selectedSongIds.has(t.id));
    }
    if (tab === 'albums') {
      return tracks.filter((t) =>
        selectedAlbumKeys.has(`${t.album.toLowerCase()}__${t.artist.toLowerCase()}`)
      );
    }
    if (tab === 'artists') {
      return tracks.filter((t) => selectedArtistKeys.has(t.artist.toLowerCase()));
    }
    return [];
  }, [tab, tracks, selectedSongIds, selectedAlbumKeys, selectedArtistKeys]);

  const handleAddSelectedToPlaylist = () => {
    const ids = getSelectedTracks().map((t) => t.id);
    if (ids.length === 0) return;
    setBatchPlaylistIds(ids);
  };

  const handleDeleteSelected = async () => {
    const selected = getSelectedTracks();
    if (selected.length === 0 || deletingBatch) return;
    setDeletingBatch(true);
    try {
      const ok = await deleteTracksFromDevice(selected);
      if (ok) {
        setToastMsg(`Deleted ${selected.length} ${selected.length === 1 ? 'song' : 'songs'} from device`);
        setSelectMode(false);
        setSelectedSongIds(new Set());
        setSelectedAlbumKeys(new Set());
        setSelectedArtistKeys(new Set());
      }
    } finally {
      setDeletingBatch(false);
    }
  };

  const renderSongItem = useCallback(
    ({ item, index }: { item: Track; index: number }) => {
      if (selectMode) {
        const checked = selectedSongIds.has(item.id);
        return (
          <TouchableRipple
            onPress={() => toggleSongSelection(item.id)}
            style={[styles.selectRow, checked && styles.selectRowActive]}>
            <View style={styles.selectInner}>
              <Checkbox
                status={checked ? 'checked' : 'unchecked'}
                color={Colors.primaryBright}
                uncheckedColor={Colors.textSubtle}
                onPress={() => toggleSongSelection(item.id)}
              />
              <AlbumArt
                trackId={item.id}
                contentUri={item.contentUri}
                artworkUri={item.artworkUri}
                size={44}
                radius={8}
              />
              <View style={styles.collMeta}>
                <Text variant="bodyLarge" numberOfLines={1} style={styles.collTitle}>
                  {item.title}
                </Text>
                <Text variant="bodySmall" numberOfLines={1} style={styles.collSub}>
                  {item.artist} • {item.album}
                </Text>
              </View>
            </View>
          </TouchableRipple>
        );
      }
      return (
        <TrackRow
          track={item}
          isCurrent={item.id === currentTrackId}
          isPlaying={isPlaying}
          isHighlighted={item.id === highlightedId}
          subtitleExtra={sortKey === 'playCount' ? `${item.playCount} plays` : item.album}
          onPress={() => playTracks(sortedTracks, index)}
          onMorePress={() => setMenuTrack(item)}
        />
      );
    },
    [selectMode, selectedSongIds, toggleSongSelection, currentTrackId, isPlaying, highlightedId, sortKey, playTracks, sortedTracks]
  );

  const canMultiSelect = tab !== 'folders';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text variant="headlineSmall" style={styles.title}>
          {selectMode ? `${selectedCount} Selected` : 'Library'}
        </Text>
        <View style={styles.headerActions}>
          {canMultiSelect && (
            <IconButton
              icon={selectMode ? 'close' : 'checkbox-multiple-marked-outline'}
              iconColor={selectMode ? Colors.primaryBright : Colors.textMuted}
              onPress={() => {
                setSelectMode((m) => !m);
                setSelectedSongIds(new Set());
                setSelectedAlbumKeys(new Set());
                setSelectedArtistKeys(new Set());
              }}
            />
          )}
          {!selectMode && tab === 'songs' && (
            <Menu
              visible={sortMenuOpen}
              onDismiss={() => setSortMenuOpen(false)}
              contentStyle={styles.menuCard}
              anchor={
                <IconButton
                  icon="sort"
                  iconColor={Colors.textMuted}
                  onPress={() => setSortMenuOpen(true)}
                />
              }>
              {SORT_OPTIONS.map((opt) => (
                <Menu.Item
                  key={opt.key}
                  title={`${opt.label}${sortKey === opt.key ? (sortDesc ? ' ↓' : ' ↑') : ''}`}
                  titleStyle={{
                    color: sortKey === opt.key ? Colors.primaryBright : Colors.text,
                  }}
                  onPress={() => {
                    const nextDesc =
                      sortKey === opt.key ? !sortDesc : opt.key === 'dateAdded' || opt.key === 'playCount';
                    void setSort(opt.key, nextDesc);
                    setSortMenuOpen(false);
                  }}
                />
              ))}
            </Menu>
          )}
          {!selectMode && (
            <IconButton
              icon="refresh"
              iconColor={Colors.textMuted}
              onPress={() => void scanAllStorage()}
            />
          )}
        </View>
      </View>

      <View style={styles.bodyWrap}>
      {tracks.length === 0 ? (
        <View style={{ flex: 1, paddingTop: STICKY_HEADER_PAD }}>
          <EmptyLibraryView />
        </View>
      ) : (
        <GestureDetector gesture={swipeTabGesture}>
        <Animated.View style={[styles.listWrap, tabContentStyle]}>
          {tab === 'songs' ? (
            <FlashList
              ref={songsListRef}
              data={sortedTracks}
              keyExtractor={(item: Track) => item.id}
              onScroll={handleListScroll}
              scrollEventThrottle={16}
              refreshControl={
                <RefreshControl
                  refreshing={scanSource === 'pull'}
                  onRefresh={() => void scanAllStorage({ source: 'pull' })}
                  tintColor={Colors.primary}
                  colors={[Colors.primary]}
                  progressBackgroundColor={Colors.surfaceHigh}
                  progressViewOffset={STICKY_HEADER_PAD}
                />
              }
              contentContainerStyle={{ paddingTop: STICKY_HEADER_PAD, paddingBottom: listBottomPad, paddingRight: 22 }}
              extraData={`${currentTrackId}_${isPlaying}_${sortKey}_${highlightedId}_${selectMode}_${selectedSongIds.size}`}
              renderItem={renderSongItem}
            />
          ) : tab === 'albums' ? (
            <FlashList
              ref={albumsListRef}
              data={filteredAlbums}
              keyExtractor={(item: AlbumSummary) => item.key}
              onScroll={handleListScroll}
              scrollEventThrottle={16}
              contentContainerStyle={{ paddingTop: STICKY_HEADER_PAD, paddingBottom: listBottomPad, paddingRight: 22 }}
              extraData={`${selectMode}_${selectedAlbumKeys.size}`}
              renderItem={({ item }: { item: AlbumSummary }) => {
                const checked = selectedAlbumKeys.has(item.key);
                return (
                  <TouchableRipple
                    style={[styles.collRow, selectMode && checked && styles.selectRowActive]}
                    onPress={() =>
                      selectMode
                        ? toggleAlbumSelection(item.key)
                        : router.push({
                            pathname: '/collection',
                            params: { type: 'album', key: item.key, title: item.title },
                          })
                    }>
                    <View style={styles.collInner}>
                      {selectMode && (
                        <Checkbox
                          status={checked ? 'checked' : 'unchecked'}
                          color={Colors.primaryBright}
                          uncheckedColor={Colors.textSubtle}
                          onPress={() => toggleAlbumSelection(item.key)}
                        />
                      )}
                      <Pressable
                        onPress={() =>
                          setPreviewArt({
                            uri: item.artworkUri,
                            title: item.title,
                            sub: item.artist,
                          })
                        }>
                        <AlbumArt
                          trackId={item.sampleTrackId}
                          contentUri={item.sampleContentUri}
                          artworkUri={item.artworkUri}
                          size={54}
                          radius={12}
                        />
                      </Pressable>
                      <View style={styles.collMeta}>
                        <Text variant="bodyLarge" numberOfLines={1} style={styles.collTitle}>
                          {item.title}
                        </Text>
                        <Text variant="bodySmall" numberOfLines={1} style={styles.collSub}>
                          {item.artist} • {item.trackCount} tracks{item.year > 0 ? ` • ${item.year}` : ''}
                        </Text>
                      </View>
                      {!selectMode && (
                        <IconButton
                          icon="playlist-plus"
                          size={22}
                          iconColor={Colors.primaryBright}
                          onPress={() => {
                            const ids = tracks
                              .filter((t) => `${t.album.toLowerCase()}__${t.artist.toLowerCase()}` === item.key)
                              .map((t) => t.id);
                            if (ids.length > 0) setBatchPlaylistIds(ids);
                          }}
                        />
                      )}
                    </View>
                  </TouchableRipple>
                );
              }}
            />
          ) : tab === 'artists' ? (
            <FlashList
              ref={artistsListRef}
              data={filteredArtists}
              keyExtractor={(item: ArtistSummary) => item.key}
              onScroll={handleListScroll}
              scrollEventThrottle={16}
              contentContainerStyle={{ paddingTop: STICKY_HEADER_PAD, paddingBottom: listBottomPad, paddingRight: 22 }}
              extraData={`${selectMode}_${selectedArtistKeys.size}`}
              renderItem={({ item }: { item: ArtistSummary }) => {
                const checked = selectedArtistKeys.has(item.key);
                return (
                  <TouchableRipple
                    style={[styles.collRow, selectMode && checked && styles.selectRowActive]}
                    onPress={() =>
                      selectMode
                        ? toggleArtistSelection(item.key)
                        : router.push({
                            pathname: '/collection',
                            params: { type: 'artist', key: item.key, title: item.name },
                          })
                    }>
                    <View style={styles.collInner}>
                      {selectMode && (
                        <Checkbox
                          status={checked ? 'checked' : 'unchecked'}
                          color={Colors.primaryBright}
                          uncheckedColor={Colors.textSubtle}
                          onPress={() => toggleArtistSelection(item.key)}
                        />
                      )}
                      <Pressable
                        onPress={() =>
                          setPreviewArt({
                            uri: artistImageMap[item.key] ?? item.artworkUri,
                            title: item.name,
                            sub: `${item.albumCount} albums • ${item.trackCount} tracks`,
                          })
                        }>
                        <AlbumArt
                          trackId={item.sampleTrackId}
                          contentUri={item.sampleContentUri}
                          artworkUri={artistImageMap[item.key] ?? item.artworkUri}
                          size={54}
                          radius={27}
                        />
                      </Pressable>
                      <View style={styles.collMeta}>
                        <Text variant="bodyLarge" numberOfLines={1} style={styles.collTitle}>
                          {item.name}
                        </Text>
                        <Text variant="bodySmall" numberOfLines={1} style={styles.collSub}>
                          {item.albumCount} albums • {item.trackCount} tracks
                        </Text>
                      </View>
                      {!selectMode && (
                        <IconButton
                          icon="playlist-plus"
                          size={22}
                          iconColor={Colors.primaryBright}
                          onPress={() => {
                            const ids = tracks
                              .filter((t) => t.artist.toLowerCase() === item.key)
                              .map((t) => t.id);
                            if (ids.length > 0) setBatchPlaylistIds(ids);
                          }}
                        />
                      )}
                    </View>
                  </TouchableRipple>
                );
              }}
            />
          ) : (
            <FlashList
              ref={foldersListRef}
              data={filteredFolders}
              keyExtractor={(item: FolderSummary) => item.key}
              onScroll={handleListScroll}
              scrollEventThrottle={16}
              contentContainerStyle={{ paddingTop: STICKY_HEADER_PAD, paddingBottom: listBottomPad, paddingRight: 22 }}
              renderItem={({ item }: { item: FolderSummary }) => (
                <TouchableRipple
                  style={styles.collRow}
                  onPress={() =>
                    router.push({
                      pathname: '/collection',
                      params: { type: 'folder', key: item.key, title: item.name },
                    })
                  }>
                  <View style={styles.collInner}>
                    <View style={styles.folderIcon}>
                      <MaterialCommunityIcons name="folder-music" size={26} color={Colors.primaryBright} />
                    </View>
                    <View style={styles.collMeta}>
                      <Text variant="bodyLarge" numberOfLines={1} style={styles.collTitle}>
                        {item.name}
                      </Text>
                      <Text variant="bodySmall" numberOfLines={1} style={styles.collSub}>
                        {item.trackCount} tracks • {formatTotalDuration(item.durationMs)} • {item.path}
                      </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={22} color={Colors.textSubtle} />
                  </View>
                </TouchableRipple>
              )}
            />
          )}

          {/* A-Z Fast Scroller on ALL tabs */}
          {visibleCount > 8 && (
            <AlphabetRail
              availableLetters={availableLetters}
              onSelectLetter={handleJumpLetter}
              bottomOffset={railBottomOffset}
            />
          )}
        </Animated.View>
        </GestureDetector>
      )}

      {/* GPU-only collapsible header overlay: NEVER unmounts or resizes FlashList during drag! */}
      <Animated.View style={[styles.stickyOverlay, stickyHeaderStyle]}>
        <Animated.View style={[styles.searchWrap, searchBarAnimStyle]}>
          <Searchbar
            placeholder={`Search ${tab}...`}
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={styles.searchbar}
            inputStyle={styles.searchInput}
            placeholderTextColor={Colors.textSubtle}
            iconColor={Colors.primaryBright}
          />
        </Animated.View>

        <View style={styles.segmentWrap}>
          <SegmentedButtons
            value={tab}
            onValueChange={(v) => handleTabChange(v as TabMode)}
            buttons={[
              { value: 'songs', label: 'Songs' },
              { value: 'albums', label: 'Albums' },
              { value: 'artists', label: 'Artists' },
              { value: 'folders', label: 'Folders' },
            ]}
            theme={{
              colors: {
                secondaryContainer: Colors.primaryContainer,
                onSecondaryContainer: Colors.onPrimaryContainer,
                outline: Colors.outline,
                onSurface: Colors.textMuted,
              },
            }}
          />
        </View>

        {tracks.length > 0 && (
          <View style={styles.actionBar}>
            <Text variant="labelMedium" style={styles.countText}>
              {visibleCount} {tab}
            </Text>
            {selectMode ? (
              <View style={styles.actionBtns}>
                <Button
                  compact
                  mode="text"
                  icon={allSelected ? 'checkbox-blank-outline' : 'checkbox-marked-outline'}
                  textColor={Colors.primaryBright}
                  onPress={handleToggleSelectAll}>
                  {allSelected ? 'Clear' : 'All'}
                </Button>
                <Button
                  compact
                  mode="contained"
                  icon="playlist-plus"
                  disabled={selectedCount === 0 || deletingBatch}
                  buttonColor={Colors.primary}
                  textColor={Colors.onPrimary}
                  onPress={handleAddSelectedToPlaylist}
                  style={styles.addBtn}>
                  Add
                </Button>
                <IconButton
                  icon="delete-outline"
                  size={21}
                  disabled={selectedCount === 0 || deletingBatch}
                  iconColor={selectedCount === 0 || deletingBatch ? Colors.textSubtle : Colors.error}
                  style={styles.deleteBtn}
                  onPress={() => void handleDeleteSelected()}
                />
              </View>
            ) : tab === 'songs' ? (
              <View style={styles.actionBtns}>
                <Button
                  compact
                  mode="text"
                  icon="play"
                  textColor={Colors.primaryBright}
                  onPress={() => playTracks(sortedTracks, 0)}>
                  Play All
                </Button>
                <Button
                  compact
                  mode="text"
                  icon="shuffle"
                  textColor={Colors.primaryBright}
                  onPress={() => playShuffled(sortedTracks)}>
                  Shuffle
                </Button>
              </View>
            ) : null}
          </View>
        )}
      </Animated.View>
      </View>

      <ArtworkPreviewModal
        visible={!!previewArt}
        artworkUri={previewArt?.uri}
        title={previewArt?.title}
        subtitle={previewArt?.sub}
        onDismiss={() => setPreviewArt(null)}
      />

      <TrackOptionsSheet
        track={menuTrack}
        onDismiss={() => setMenuTrack(null)}
        onAddToPlaylist={(t) => setPlaylistTrack(t)}
      />
      <PlaylistPickerDialog
        visible={!!playlistTrack || !!batchPlaylistIds}
        trackId={playlistTrack?.id ?? null}
        trackIds={batchPlaylistIds ?? undefined}
        trackTitle={
          batchPlaylistIds
            ? `${batchPlaylistIds.length} songs selected`
            : playlistTrack?.title
        }
        onDismiss={() => {
          setPlaylistTrack(null);
          setBatchPlaylistIds(null);
        }}
        onAdded={(plName, count) => {
          setToastMsg(`Added ${count} ${count === 1 ? 'song' : 'songs'} to "${plName}"`);
          if (batchPlaylistIds) {
            setSelectMode(false);
            setSelectedSongIds(new Set());
            setSelectedAlbumKeys(new Set());
            setSelectedArtistKeys(new Set());
          }
        }}
      />
      <Snackbar
        visible={!!toastMsg}
        onDismiss={() => setToastMsg(null)}
        duration={2400}
        style={{ backgroundColor: Colors.surfaceHigh, marginBottom: currentTrackId ? 175 : 95 }}>
        <Text style={{ color: Colors.text }}>{toastMsg}</Text>
      </Snackbar>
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
    paddingLeft: 18,
    paddingRight: 8,
    paddingTop: 10,
    paddingBottom: 2,
    backgroundColor: Colors.background,
    zIndex: 20,
  },
  bodyWrap: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  stickyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.background,
    zIndex: 10,
  },
  title: {
    color: Colors.text,
    fontWeight: '900',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchWrap: {
    height: SEARCH_BAR_H,
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 4,
    justifyContent: 'center',
  },
  searchbar: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    elevation: 0,
  },
  searchInput: {
    color: Colors.text,
    minHeight: 0,
    paddingVertical: 0,
    fontSize: 14,
  },
  menuCard: {
    backgroundColor: Colors.surfaceHigh,
    borderRadius: 14,
  },
  segmentWrap: {
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  listWrap: {
    flex: 1,
    position: 'relative',
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 2,
  },
  countText: {
    color: Colors.textMuted,
  },
  actionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addBtn: {
    borderRadius: 14,
  },
  deleteBtn: {
    margin: 0,
    width: 34,
    height: 34,
  },
  collRow: {
    marginHorizontal: 10,
    marginVertical: 2,
    borderRadius: 14,
  },
  collInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  selectRow: {
    marginHorizontal: 10,
    marginVertical: 2,
    borderRadius: 14,
  },
  selectRowActive: {
    backgroundColor: 'rgba(76, 155, 255, 0.14)',
  },
  selectInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  collMeta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 6,
  },
  collTitle: {
    color: Colors.text,
    fontWeight: '600',
  },
  collSub: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  folderIcon: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: Colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
