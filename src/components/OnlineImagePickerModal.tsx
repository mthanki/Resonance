import React, { useEffect, useState } from 'react';
import { Dimensions, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, IconButton, Searchbar, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  WIKI_HEADERS,
  searchArtistImagesPage,
  type ArtistImageCandidate,
} from '@/services/artistLookup';
import { Colors } from '@/theme/tokens';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

interface Props {
  visible: boolean;
  initialQuery: string;
  quickQueries?: Array<{ label: string; query: string }>;
  title?: string;
  onSelect: (image: ArtistImageCandidate) => Promise<void> | void;
  onDismiss: () => void;
}

export function OnlineImagePickerModal({
  visible,
  initialQuery,
  quickQueries = [],
  title = 'Search Images Online',
  onSelect,
  onDismiss,
}: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<ArtistImageCandidate[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<ArtistImageCandidate | null>(null);

  const runSearch = async (q: string, reset = true, offset = 0) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const page = await searchArtistImagesPage(trimmed, offset, 24);
      setItems((prev) => {
        if (reset) return page.items;
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...page.items.filter((x) => !seen.has(x.id))];
      });
      setNextOffset(page.nextOffset);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setQuery(initialQuery);
    void runSearch(initialQuery, true, 0);
  }, [visible, initialQuery]);

  const handleUse = async (item: ArtistImageCandidate) => {
    setSavingId(item.id);
    try {
      await onSelect(item);
      setPreviewItem(null);
      onDismiss();
    } finally {
      setSavingId(null);
    }
  };

  const maxPreview = Math.min(SCREEN_W - 28, SCREEN_H - 220);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onDismiss}>
      <View style={[styles.root, { paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.topBar}>
          <IconButton icon="close" iconColor="#FFFFFF" onPress={onDismiss} />
          <Text variant="titleMedium" style={styles.topTitle}>
            {title}
          </Text>
          <View style={{ width: 48 }} />
        </View>

        <View style={styles.searchWrap}>
          <Searchbar
            placeholder="Search Wikimedia Commons..."
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void runSearch(query, true, 0)}
            style={styles.searchbar}
            inputStyle={{ color: '#FFFFFF', minHeight: 0, paddingVertical: 0, fontSize: 14 }}
            placeholderTextColor="#717171"
            iconColor={Colors.primaryBright}
          />
          {quickQueries.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
              {quickQueries.map((qq) => (
                <Chip
                  key={qq.label}
                  compact
                  style={styles.chip}
                  textStyle={styles.chipText}
                  onPress={() => {
                    setQuery(qq.query);
                    void runSearch(qq.query, true, 0);
                  }}>
                  {qq.label}
                </Chip>
              ))}
            </ScrollView>
          )}
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.primary} size="large" />
          </View>
        ) : items.length === 0 ? (
          <View style={styles.center}>
            <Text variant="bodyMedium" style={styles.muted}>
              No images found. Try a broader search query.
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <Text variant="labelSmall" style={[styles.muted, { marginBottom: 8 }]}>
              {items.length} results • Tap any photo to preview full screen
            </Text>
            <View style={styles.grid}>
              {items.map((img) => {
                const isSaving = savingId === img.id;
                return (
                  <Pressable
                    key={img.id}
                    onPress={() => setPreviewItem(img)}
                    style={styles.tile}>
                    <Image
                      source={{ uri: img.thumbUrl, headers: WIKI_HEADERS }}
                      style={styles.thumb}
                      resizeMode="cover"
                    />
                    {isSaving && (
                      <View style={styles.savingOverlay}>
                        <ActivityIndicator color="#FFFFFF" />
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
            {nextOffset !== null && (
              <Button
                mode="outlined"
                loading={loadingMore}
                disabled={loadingMore}
                textColor={Colors.primaryBright}
                style={styles.loadMoreBtn}
                onPress={() => void runSearch(query, false, nextOffset)}>
                Load More Photos
              </Button>
            )}
          </ScrollView>
        )}

        {/* Fullscreen Image Preview with Save Button */}
        <Modal
          visible={!!previewItem}
          transparent
          animationType="fade"
          onRequestClose={() => setPreviewItem(null)}>
          <View style={[styles.previewBackdrop, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.previewTop}>
              <IconButton icon="close" size={28} iconColor="#FFFFFF" onPress={() => setPreviewItem(null)} />
            </View>
            {previewItem && (
              <View style={styles.previewCenter}>
                <Image
                  source={{ uri: previewItem.thumbUrl || previewItem.fullUrl, headers: WIKI_HEADERS }}
                  style={{ width: maxPreview, height: maxPreview, borderRadius: 16 }}
                  resizeMode="contain"
                />
                <Text variant="labelSmall" numberOfLines={2} style={styles.previewCaption}>
                  {previewItem.title}
                </Text>
                <Button
                  mode="contained"
                  icon="check"
                  loading={savingId === previewItem.id}
                  disabled={!!savingId}
                  buttonColor={Colors.primary}
                  textColor="#FFFFFF"
                  style={styles.useBtn}
                  onPress={() => void handleUse(previewItem)}>
                  Use This Image
                </Button>
              </View>
            )}
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  topTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  searchWrap: {
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  searchbar: {
    backgroundColor: '#181818',
    borderRadius: 12,
    height: 44,
    elevation: 0,
  },
  chipsRow: {
    gap: 8,
    paddingTop: 10,
  },
  chip: {
    backgroundColor: '#1F1F1F',
  },
  chipText: {
    color: '#EEEEEE',
    fontSize: 12,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  muted: {
    color: '#8E8E8E',
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 28,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tile: {
    width: '31.8%',
    aspectRatio: 1,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#181818',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  savingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreBtn: {
    marginTop: 16,
    borderColor: Colors.primary,
    borderRadius: 14,
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.96)',
    justifyContent: 'center',
  },
  previewTop: {
    position: 'absolute',
    top: 36,
    right: 8,
    zIndex: 10,
  },
  previewCenter: {
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  previewCaption: {
    color: '#AAAAAA',
    marginTop: 12,
    textAlign: 'center',
  },
  useBtn: {
    marginTop: 16,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
});
