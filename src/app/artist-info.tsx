import React, { useEffect, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Button,
  IconButton,
  Searchbar,
  Snackbar,
  Text,
  TouchableRipple,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageCropperModal } from '@/components/ImageCropperModal';
import { OnlineImagePickerModal } from '@/components/OnlineImagePickerModal';
import {
  WIKI_HEADERS,
  downloadImageWithFallback,
  lookupArtistInfo,
  searchArtistImagesPage,
  type ArtistBioResult,
  type ArtistImageCandidate,
} from '@/services/artistLookup';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';

const DEFAULT_ART = require('@/assets/images/default-album-art.png');

export default function ArtistInfoScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const artistName = (name ?? 'Unknown Artist').trim();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const artistImageMap = useLibraryStore((s) => s.artistImageMap);
  const setArtistImageLocal = useLibraryStore((s) => s.setArtistImageLocal);
  const clearArtistImageLocal = useLibraryStore((s) => s.clearArtistImageLocal);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const savedArtUri = artistImageMap[artistName.toLowerCase()];

  const [bio, setBio] = useState<ArtistBioResult | null>(null);
  const [loadingBio, setLoadingBio] = useState(true);
  const [imgQuery, setImgQuery] = useState(artistName);
  const [images, setImages] = useState<ArtistImageCandidate[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingImgs, setLoadingImgs] = useState(true);
  const [loadingMoreImgs, setLoadingMoreImgs] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [cropUri, setCropUri] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [snackMsg, setSnackMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingBio(true);
    setLoadingImgs(true);
    void lookupArtistInfo(artistName).then((res) => {
      if (!active) return;
      setBio(res);
      setLoadingBio(false);
    });
    void searchArtistImagesPage(artistName, 0, 20).then((page) => {
      if (!active) return;
      setImages(page.items);
      setNextOffset(page.nextOffset);
      setLoadingImgs(false);
    });
    return () => {
      active = false;
    };
  }, [artistName]);

  const handleSearchImages = () => {
    setLoadingImgs(true);
    void searchArtistImagesPage(imgQuery, 0, 20).then((page) => {
      setImages(page.items);
      setNextOffset(page.nextOffset);
      setLoadingImgs(false);
    });
  };

  const handleLoadMoreImages = () => {
    if (nextOffset === null || loadingMoreImgs) return;
    setLoadingMoreImgs(true);
    void searchArtistImagesPage(imgQuery, nextOffset, 20).then((page) => {
      setImages((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...page.items.filter((x) => !seen.has(x.id))];
      });
      setNextOffset(page.nextOffset);
      setLoadingMoreImgs(false);
    });
  };

  const handlePickImage = async (id: string, url: string) => {
    setSavingId(id);
    try {
      const tempDir = new Directory(Paths.cache, 'crop_tmp');
      if (!tempDir.exists) {
        tempDir.create({ intermediates: true, idempotent: true });
      }
      const destFile = new File(tempDir, `artist_${Date.now()}.jpg`);
      const downloaded = await downloadImageWithFallback(url, destFile);
      setCropUri(downloaded.uri);
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Failed to load image');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveCroppedArtistImage = async (croppedUri: string) => {
    try {
      const artDir = new Directory(Paths.document, 'artist_art');
      if (!artDir.exists) {
        artDir.create({ intermediates: true, idempotent: true });
      }
      const safeSlug = artistName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'artist';
      const dest = new File(artDir, `${safeSlug}_${Date.now()}.jpg`);
      new File(croppedUri).copy(dest);
      await setArtistImageLocal(artistName, dest.uri);
      setSnackMsg('Artist image saved offline!');
    } catch (e) {
      setSnackMsg(e instanceof Error ? e.message : 'Failed to save cropped image');
    } finally {
      setCropUri(null);
    }
  };

  const heroUri = savedArtUri || bio?.heroImageUrl;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.navBar}>
        <IconButton icon="arrow-left" iconColor="#FFFFFF" onPress={() => router.back()} />
        <Text variant="titleMedium" numberOfLines={1} style={styles.navTitle}>
          About Artist
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: currentTrackId ? 150 + insets.bottom : 40 + insets.bottom,
        }}>
        {/* Hero Portrait */}
        <View style={styles.hero}>
          <Image
            source={
              heroUri
                ? heroUri.startsWith('http')
                  ? { uri: heroUri, headers: WIKI_HEADERS }
                  : { uri: heroUri }
                : DEFAULT_ART
            }
            style={styles.heroImg}
            resizeMode="cover"
          />
          <View style={styles.heroMeta}>
            <Text variant="headlineSmall" style={styles.artistTitle}>
              {artistName}
            </Text>
            <View style={styles.heroActions}>
              {bio?.heroImageUrl && savedArtUri !== bio.heroImageUrl && (
                <Button
                  compact
                  mode="contained"
                  buttonColor={Colors.primary}
                  textColor="#FFFFFF"
                  loading={savingId === 'wiki_hero'}
                  onPress={() => void handlePickImage('wiki_hero', bio.heroImageUrl!)}>
                  Use Photo
                </Button>
              )}
              {savedArtUri && (
                <Button
                  compact
                  mode="outlined"
                  textColor="#CCCCCC"
                  style={{ borderColor: '#333333' }}
                  onPress={() => {
                    void clearArtistImageLocal(artistName);
                    setSnackMsg('Custom artist image cleared');
                  }}>
                  Reset
                </Button>
              )}
            </View>
          </View>
        </View>

        {/* Bio Card (Wikipedia - Free, No Key) */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text variant="titleMedium" style={styles.cardTitle}>
              Biography
            </Text>
            {bio?.source === 'wikipedia' && (
              <Text variant="labelSmall" style={styles.sourceBadge}>
                Wikipedia
              </Text>
            )}
          </View>
          {loadingBio ? (
            <ActivityIndicator color={Colors.primary} style={{ marginVertical: 18 }} />
          ) : bio?.bio ? (
            <>
              <Text variant="bodyMedium" style={styles.bioText}>
                {bio.bio}
              </Text>
              {bio.pageUrl && (
                <Button
                  compact
                  mode="text"
                  icon="open-in-new"
                  textColor={Colors.primaryBright}
                  style={{ alignSelf: 'flex-start', marginTop: 6, marginLeft: -8 }}
                  onPress={() => void Linking.openURL(bio.pageUrl!)}>
                  Read more on Wikipedia
                </Button>
              )}
            </>
          ) : (
            <Text variant="bodySmall" style={styles.muted}>
              No Wikipedia article found (or device is offline).
            </Text>
          )}
        </View>

        {/* Free Wikimedia Commons Image Search */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text variant="titleMedium" style={styles.cardTitle}>
              Choose Artist Image
            </Text>
            <Button compact mode="text" textColor={Colors.primaryBright} onPress={() => setGalleryOpen(true)}>
              Full View
            </Button>
          </View>
          <Text variant="labelSmall" style={[styles.muted, { marginBottom: 10 }]}>
            Powered by Wikimedia Commons (free, no key needed). Tap any photo to save it offline, or tap Full View to preview large.
          </Text>
          <Searchbar
            placeholder="Search artist photos..."
            value={imgQuery}
            onChangeText={setImgQuery}
            onSubmitEditing={handleSearchImages}
            style={styles.searchbar}
            inputStyle={{ color: '#FFFFFF', minHeight: 0, paddingVertical: 0, fontSize: 14 }}
            placeholderTextColor="#717171"
            iconColor={Colors.primaryBright}
          />
          {loadingImgs ? (
            <ActivityIndicator color={Colors.primary} style={{ marginVertical: 24 }} />
          ) : images.length === 0 ? (
            <Text variant="bodySmall" style={[styles.muted, { textAlign: 'center', marginVertical: 16 }]}>
              No images found. Try a broader search query.
            </Text>
          ) : (
            <>
              <View style={styles.imgGrid}>
                {images.map((img) => {
                  const isSaving = savingId === img.id;
                  return (
                    <TouchableRipple
                      key={img.id}
                      onPress={() => void handlePickImage(img.id, img.thumbUrl || img.fullUrl)}
                      style={styles.imgTile}>
                      <View style={styles.imgTileInner}>
                        <Image
                          source={{ uri: img.thumbUrl, headers: WIKI_HEADERS }}
                          style={styles.imgThumb}
                          resizeMode="cover"
                        />
                        {isSaving && (
                          <View style={styles.savingOverlay}>
                            <ActivityIndicator color="#FFFFFF" />
                          </View>
                        )}
                      </View>
                    </TouchableRipple>
                  );
                })}
              </View>
              {nextOffset !== null && (
                <Button
                  mode="outlined"
                  loading={loadingMoreImgs}
                  disabled={loadingMoreImgs}
                  textColor={Colors.primaryBright}
                  style={{ marginTop: 12, borderColor: Colors.primary, borderRadius: 12 }}
                  onPress={handleLoadMoreImages}>
                  Load More Photos
                </Button>
              )}
            </>
          )}
        </View>
      </ScrollView>

      <OnlineImagePickerModal
        visible={galleryOpen}
        initialQuery={imgQuery || artistName}
        quickQueries={[
          { label: artistName, query: artistName },
          { label: `${artistName} live`, query: `${artistName} concert` },
          { label: `${artistName} portrait`, query: `${artistName} portrait` },
        ]}
        title={`${artistName} Photos`}
        onSelect={async (img) => {
          await handlePickImage(img.id, img.fullUrl || img.thumbUrl);
        }}
        onDismiss={() => setGalleryOpen(false)}
      />

      <ImageCropperModal
        visible={!!cropUri}
        imageUri={cropUri}
        title="Crop Artist Photo"
        onConfirm={handleSaveCroppedArtistImage}
        onCancel={() => setCropUri(null)}
      />

      <Snackbar
        visible={!!snackMsg}
        onDismiss={() => setSnackMsg(null)}
        duration={2400}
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
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  navTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  heroImg: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#161616',
  },
  heroMeta: {
    flex: 1,
  },
  artistTitle: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  heroActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  card: {
    backgroundColor: '#111111',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#222222',
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cardTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sourceBadge: {
    color: Colors.primaryBright,
    fontWeight: '600',
  },
  bioText: {
    color: '#DCDCDC',
    lineHeight: 22,
  },
  muted: {
    color: '#8E8E8E',
    lineHeight: 19,
  },
  searchbar: {
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    height: 42,
    marginBottom: 12,
    elevation: 0,
  },
  imgGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  imgTile: {
    width: '31.8%',
    aspectRatio: 1,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
  },
  imgTileInner: {
    width: '100%',
    height: '100%',
  },
  imgThumb: {
    width: '100%',
    height: '100%',
  },
  savingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
