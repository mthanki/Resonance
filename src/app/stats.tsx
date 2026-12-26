import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { IconButton, ProgressBar, Text, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumArt } from '@/components/AlbumArt';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import { formatTotalDuration } from '@/utils/format';

export default function StatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tracks = useLibraryStore((s) => s.tracks);
  const artistImageMap = useLibraryStore((s) => s.artistImageMap);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playTracks = usePlayerStore((s) => s.playTracks);

  const stats = useMemo(() => {
    const totalPlays = tracks.reduce((s, t) => s + t.playCount, 0);
    const totalListenMs = tracks.reduce((s, t) => s + t.totalListenMs, 0);
    const totalHours = totalListenMs / 3_600_000;
    let earliestTs: number | null = null;
    for (const t of tracks) {
      const refTs =
        t.firstPlayedAt && t.firstPlayedAt > 0
          ? t.firstPlayedAt
          : t.lastPlayedAt && t.lastPlayedAt > 0
            ? t.lastPlayedAt
            : null;
      if (refTs !== null && (earliestTs === null || refTs < earliestTs)) {
        earliestTs = refTs;
      }
    }
    const spanDays =
      earliestTs !== null ? Math.max(1, (Date.now() - earliestTs) / 86_400_000) : 0;
    const hoursPerDay = spanDays > 0 ? totalHours / spanDays : 0;
    const favorites = tracks.filter((t) => t.isFavorite).length;
    const playedTracks = tracks.filter((t) => t.playCount > 0).length;
    const libraryPct = tracks.length > 0 ? Math.round((playedTracks / tracks.length) * 100) : 0;

    const topTracks = [...tracks]
      .filter((t) => t.playCount > 0)
      .sort((a, b) => b.playCount - a.playCount || b.totalListenMs - a.totalListenMs)
      .slice(0, 10);

    const artistMap = new Map<string, { name: string; plays: number; listenMs: number; sampleTrackId: string; artworkUri?: string | null }>();
    for (const t of tracks) {
      if (t.playCount <= 0) continue;
      const k = t.artist.toLowerCase();
      const prev = artistMap.get(k);
      if (prev) {
        prev.plays += t.playCount;
        prev.listenMs += t.totalListenMs;
      } else {
        artistMap.set(k, {
          name: t.artist,
          plays: t.playCount,
          listenMs: t.totalListenMs,
          sampleTrackId: t.id,
          artworkUri: artistImageMap[k] ?? t.artworkUri,
        });
      }
    }
    const topArtists = Array.from(artistMap.values())
      .sort((a, b) => b.plays - a.plays || b.listenMs - a.listenMs)
      .slice(0, 8);

    const formatCounts = new Map<string, number>();
    for (const t of tracks) {
      const f = (t.format || 'AUDIO').toUpperCase();
      formatCounts.set(f, (formatCounts.get(f) ?? 0) + 1);
    }
    const formats = Array.from(formatCounts.entries()).sort((a, b) => b[1] - a[1]);

    return {
      totalPlays,
      totalListenMs,
      totalHours,
      hoursPerDay,
      spanDays,
      favorites,
      playedTracks,
      libraryPct,
      topTracks,
      topArtists,
      formats,
    };
  }, [tracks, artistImageMap]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <Text variant="titleLarge" style={styles.title}>
          Resonance Wrapped
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: currentTrackId ? 140 + insets.bottom : 32 + insets.bottom,
        }}>
        {/* Hero Summary Tiles */}
        <View style={styles.heroGrid}>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="clock-outline" size={24} color={Colors.primary} />
            <Text variant="headlineSmall" style={styles.statVal}>
              {formatTotalDuration(stats.totalListenMs)}
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              Time Listened
            </Text>
          </View>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="timer-outline" size={24} color="#38BDF8" />
            <Text variant="headlineSmall" style={styles.statVal}>
              {stats.totalHours >= 100 ? stats.totalHours.toFixed(0) : stats.totalHours.toFixed(1)} h
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              Hours Listened
            </Text>
          </View>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="chart-timeline-variant" size={24} color="#A78BFA" />
            <Text variant="headlineSmall" style={styles.statVal}>
              {stats.hoursPerDay.toFixed(2)} h
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              {stats.spanDays > 0
                ? `Hours / Day (${Math.max(1, Math.round(stats.spanDays))}d)`
                : 'Hours / Day'}
            </Text>
          </View>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="play-circle-outline" size={24} color="#34D399" />
            <Text variant="headlineSmall" style={styles.statVal}>
              {stats.totalPlays}
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              Total Plays
            </Text>
          </View>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="heart-outline" size={24} color="#F472B6" />
            <Text variant="headlineSmall" style={styles.statVal}>
              {stats.favorites}
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              Favorites
            </Text>
          </View>
          <View style={styles.statTile}>
            <MaterialCommunityIcons name="compass-outline" size={24} color="#FBBF24" />
            <Text variant="headlineSmall" style={styles.statVal}>
              {stats.libraryPct}%
            </Text>
            <Text variant="labelSmall" style={styles.statLabel}>
              Library Explored
            </Text>
          </View>
        </View>

        {/* Top Artists */}
        <Text variant="titleMedium" style={styles.sectionTitle}>
          Top Artists
        </Text>
        {stats.topArtists.length === 0 ? (
          <Text variant="bodySmall" style={styles.muted}>
            Play some music to build your offline listening stats!
          </Text>
        ) : (
          <View style={styles.card}>
            {stats.topArtists.map((a, idx) => (
              <TouchableRipple
                key={a.name}
                onPress={() =>
                  router.push({
                    pathname: '/collection',
                    params: { type: 'artist', key: a.name.toLowerCase(), title: a.name },
                  })
                }
                style={styles.row}>
                <View style={styles.rowInner}>
                  <Text style={styles.rank}>{idx + 1}</Text>
                  <AlbumArt trackId={a.sampleTrackId} artworkUri={a.artworkUri} size={42} radius={21} />
                  <View style={styles.rowMeta}>
                    <Text numberOfLines={1} style={styles.rowTitle}>
                      {a.name}
                    </Text>
                    <Text style={styles.rowSub}>
                      {a.plays} plays • {formatTotalDuration(a.listenMs)}
                    </Text>
                  </View>
                </View>
              </TouchableRipple>
            ))}
          </View>
        )}

        {/* Top Tracks */}
        {stats.topTracks.length > 0 && (
          <>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Top Tracks
            </Text>
            <View style={styles.card}>
              {stats.topTracks.map((t, idx) => (
                <TouchableRipple
                  key={t.id}
                  onPress={() => playTracks(stats.topTracks, idx)}
                  style={styles.row}>
                  <View style={styles.rowInner}>
                    <Text style={styles.rank}>{idx + 1}</Text>
                    <AlbumArt trackId={t.id} contentUri={t.contentUri} artworkUri={t.artworkUri} size={42} radius={8} />
                    <View style={styles.rowMeta}>
                      <Text numberOfLines={1} style={styles.rowTitle}>
                        {t.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.rowSub}>
                        {t.artist} • {t.playCount} plays
                      </Text>
                    </View>
                  </View>
                </TouchableRipple>
              ))}
            </View>
          </>
        )}

        {/* Library Formats Breakdown */}
        <Text variant="titleMedium" style={styles.sectionTitle}>
          Audio Formats
        </Text>
        <View style={[styles.card, { padding: 14, gap: 10 }]}>
          {stats.formats.map(([fmt, count]) => {
            const ratio = tracks.length > 0 ? count / tracks.length : 0;
            return (
              <View key={fmt}>
                <View style={styles.fmtRow}>
                  <Text style={styles.rowTitle}>{fmt}</Text>
                  <Text style={styles.rowSub}>
                    {count} ({Math.round(ratio * 100)}%)
                  </Text>
                </View>
                <ProgressBar progress={ratio} color={Colors.primary} style={styles.bar} />
              </View>
            );
          })}
        </View>
      </ScrollView>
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
  heroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
    marginBottom: 16,
  },
  statTile: {
    width: '48.3%',
    backgroundColor: '#121212',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#222222',
    gap: 4,
  },
  statVal: {
    color: '#FFFFFF',
    fontWeight: '900',
    marginTop: 4,
  },
  statLabel: {
    color: '#9E9E9E',
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 8,
  },
  muted: {
    color: '#8E8E8E',
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#121212',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#222222',
    overflow: 'hidden',
    marginBottom: 10,
  },
  row: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rank: {
    color: Colors.primaryBright,
    fontWeight: '900',
    width: 22,
    textAlign: 'center',
    fontSize: 15,
  },
  rowMeta: {
    flex: 1,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14.5,
  },
  rowSub: {
    color: '#9E9E9E',
    fontSize: 12,
    marginTop: 1,
  },
  fmtRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  bar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#222222',
  },
});
