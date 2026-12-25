import React, { memo, useEffect } from 'react';
import { Image, StyleSheet } from 'react-native';
import { useLibraryStore } from '@/store/useLibraryStore';
import { Colors } from '@/theme/tokens';

const DEFAULT_ALBUM_ART = require('@/assets/images/default-album-art.png');

interface Props {
  trackId?: string;
  contentUri?: string;
  artworkUri?: string | null;
  size: number;
  radius?: number;
  iconSize?: number;
  fit?: 'cover' | 'contain';
}

export const AlbumArt = memo(function AlbumArt({
  trackId,
  contentUri,
  artworkUri,
  size,
  radius = 12,
  fit = 'cover',
}: Props) {
  const ensureArtworkLoaded = useLibraryStore((s) => s.ensureArtworkLoaded);
  const storeArt = useLibraryStore((s) => (trackId ? s.artworkMap[trackId] : undefined));
  // Ignore legacy 512px cached thumbs (without _hq.jpg) so full-res embeddedPicture is fetched
  const rawUri = artworkUri ?? storeArt ?? null;
  const resolvedUri = rawUri && rawUri.includes('_hq.jpg') ? rawUri : null;

  useEffect(() => {
    if (!resolvedUri && trackId && contentUri) {
      ensureArtworkLoaded(trackId, contentUri);
    }
  }, [resolvedUri, trackId, contentUri, ensureArtworkLoaded]);

  if (resolvedUri) {
    return (
      <Image
        source={{ uri: resolvedUri }}
        fadeDuration={0}
        style={[styles.image, { width: size, height: size, borderRadius: radius }]}
        resizeMode={fit}
      />
    );
  }

  return (
    <Image
      source={DEFAULT_ALBUM_ART}
      fadeDuration={0}
      style={[
        styles.placeholder,
        { width: size, height: size, borderRadius: radius },
      ]}
      resizeMode="cover"
    />
  );
});

const styles = StyleSheet.create({
  image: {
    backgroundColor: '#05080F',
  },
  placeholder: {
    backgroundColor: '#020409',
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
});
