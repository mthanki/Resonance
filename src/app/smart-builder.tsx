import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Chip, IconButton, Snackbar, Switch, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';

const DAY_MS = 86_400_000;

export default function SmartBuilderScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tracks = useLibraryStore((s) => s.tracks);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addManyToPlaylist = useLibraryStore((s) => s.addManyToPlaylist);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const [name, setName] = useState('My Smart Mix');
  const [minPlays, setMinPlays] = useState('0');
  const [minMinutes, setMinMinutes] = useState('0');
  const [addedDays, setAddedDays] = useState('0');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [saving, setSaving] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);

  const matched = useMemo(() => {
    const mp = parseInt(minPlays, 10) || 0;
    const mm = (parseFloat(minMinutes) || 0) * 60_000;
    const ad = parseInt(addedDays, 10) || 0;
    const cutoff = ad > 0 ? Date.now() - ad * DAY_MS : 0;
    const kw = keyword.trim().toLowerCase();

    return tracks.filter((t) => {
      if (favoritesOnly && !t.isFavorite) return false;
      if (mp > 0 && t.playCount < mp) return false;
      if (mm > 0 && t.durationMs < mm) return false;
      if (cutoff > 0 && t.dateAdded * 1000 < cutoff && t.dateAdded < cutoff) return false;
      if (
        kw &&
        !t.title.toLowerCase().includes(kw) &&
        !t.artist.toLowerCase().includes(kw) &&
        !t.album.toLowerCase().includes(kw) &&
        !t.folderName.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [tracks, minPlays, minMinutes, addedDays, favoritesOnly, keyword]);

  const handleSavePlaylist = async () => {
    const trimmed = name.trim();
    if (!trimmed || matched.length === 0) return;
    setSaving(true);
    try {
      const pl = await createPlaylist(trimmed, `Smart mix • ${matched.length} tracks`);
      await addManyToPlaylist(
        pl.id,
        matched.map((t) => t.id)
      );
      setSnack(`Created "${pl.name}" with ${matched.length} songs!`);
      setTimeout(() => router.back(), 700);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <Text variant="titleLarge" style={styles.title}>
          Smart Playlist Builder
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: currentTrackId ? 140 + insets.bottom : 32 + insets.bottom,
        }}>
        <TextInput
          mode="outlined"
          label="Playlist Name"
          value={name}
          onChangeText={setName}
          style={styles.input}
          outlineColor={Colors.outline}
          activeOutlineColor="#FFFFFF"
          textColor="#FFFFFF"
        />

        <Text variant="labelLarge" style={styles.sectionLabel}>
          Quick Presets
        </Text>
        <View style={styles.chips}>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              setName('Heavy Favorites');
              setMinPlays('5');
              setMinMinutes('0');
              setAddedDays('0');
              setFavoritesOnly(true);
            }}>
            Played 5+ & Loved
          </Chip>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              setName('Long Deep Cuts');
              setMinPlays('0');
              setMinMinutes('5');
              setAddedDays('0');
              setFavoritesOnly(false);
            }}>
            5+ Min Tracks
          </Chip>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              setName('Fresh Last 60 Days');
              setMinPlays('0');
              setMinMinutes('0');
              setAddedDays('60');
              setFavoritesOnly(false);
            }}>
            Last 60 Days
          </Chip>
        </View>

        <View style={styles.row}>
          <TextInput
            mode="outlined"
            label="Min Plays"
            value={minPlays}
            keyboardType="number-pad"
            onChangeText={setMinPlays}
            style={[styles.input, { flex: 1 }]}
            outlineColor={Colors.outline}
            activeOutlineColor="#FFFFFF"
            textColor="#FFFFFF"
          />
          <TextInput
            mode="outlined"
            label="Min Minutes"
            value={minMinutes}
            keyboardType="decimal-pad"
            onChangeText={setMinMinutes}
            style={[styles.input, { flex: 1 }]}
            outlineColor={Colors.outline}
            activeOutlineColor="#FFFFFF"
            textColor="#FFFFFF"
          />
        </View>

        <TextInput
          mode="outlined"
          label="Added in Last N Days (0 = any)"
          value={addedDays}
          keyboardType="number-pad"
          onChangeText={setAddedDays}
          style={styles.input}
          outlineColor={Colors.outline}
          activeOutlineColor="#FFFFFF"
          textColor="#FFFFFF"
        />

        <TextInput
          mode="outlined"
          label="Contains keyword (artist / album / folder)"
          value={keyword}
          onChangeText={setKeyword}
          style={styles.input}
          outlineColor={Colors.outline}
          activeOutlineColor="#FFFFFF"
          textColor="#FFFFFF"
        />

        <View style={styles.switchRow}>
          <Text variant="bodyLarge" style={{ color: '#FFFFFF' }}>
            Favorites only
          </Text>
          <Switch value={favoritesOnly} onValueChange={setFavoritesOnly} color={Colors.primary} />
        </View>

        <View style={styles.previewBox}>
          <Text variant="headlineMedium" style={{ color: '#FFFFFF', fontWeight: '900' }}>
            {matched.length}
          </Text>
          <Text variant="bodySmall" style={{ color: '#AAAAAA' }}>
            matching songs from your library
          </Text>
        </View>

        <Button
          mode="contained"
          loading={saving}
          disabled={!name.trim() || matched.length === 0 || saving}
          buttonColor="#FFFFFF"
          textColor="#000000"
          style={styles.saveBtn}
          onPress={() => void handleSavePlaylist()}>
          Create Smart Playlist
        </Button>
      </ScrollView>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={2200}>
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
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingBottom: 6,
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  input: {
    backgroundColor: '#111111',
    marginBottom: 10,
  },
  sectionLabel: {
    color: '#AAAAAA',
    marginBottom: 6,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    backgroundColor: '#1F1F1F',
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#111111',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#222222',
    marginBottom: 14,
  },
  previewBox: {
    alignItems: 'center',
    paddingVertical: 18,
    backgroundColor: '#121212',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#262626',
    marginBottom: 14,
  },
  saveBtn: {
    borderRadius: 16,
    paddingVertical: 4,
  },
});
