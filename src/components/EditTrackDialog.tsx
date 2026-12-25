import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { ImageCropperModal } from './ImageCropperModal';
import { OnlineImagePickerModal } from './OnlineImagePickerModal';
import { downloadImageWithFallback } from '@/services/artistLookup';
import { useLibraryStore } from '@/store/useLibraryStore';
import { Colors } from '@/theme/tokens';
import type { Track } from '@/types/music';

const DEFAULT_ALBUM_ART = require('@/assets/images/default-album-art.png');

interface Props {
  track: Track | null;
  onDismiss: () => void;
}

export function EditTrackDialog({ track, onDismiss }: Props) {
  const updateTrackMeta = useLibraryStore((s) => s.updateTrackMeta);
  const storeArt = useLibraryStore((s) => (track ? s.artworkMap[track.id] : undefined));

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [year, setYear] = useState('');
  const [trackNum, setTrackNum] = useState('');
  const [previewArt, setPreviewArt] = useState<string | null | undefined>(undefined);
  const [onlinePickerOpen, setOnlinePickerOpen] = useState(false);
  const [cropUri, setCropUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtist(track.artist);
    setAlbum(track.album);
    setYear(track.year > 0 ? String(track.year) : '');
    setTrackNum(track.trackNumber > 0 ? String(track.trackNumber) : '');
    setPreviewArt(undefined);
  }, [track]);

  if (!track) return null;

  const displayedArt = previewArt !== undefined ? previewArt : track.artworkUri ?? storeArt ?? null;

  const persistCroppedArt = (sourceUri: string) => {
    const customDir = new Directory(Paths.document, 'custom_art');
    if (!customDir.exists) {
      customDir.create({ intermediates: true, idempotent: true });
    }
    const safeId = track.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const destFile = new File(customDir, `${safeId}_${Date.now()}_hq.jpg`);
    new File(sourceUri).copy(destFile);
    setPreviewArt(destFile.uri);
  };

  const handlePickImage = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const pickedUri = res.assets[0].uri;
      setCropUri(pickedUri);
    } catch {
      // Ignore cancel or copy failure
    }
  };

  const handleSave = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await updateTrackMeta(track.id, {
        title: title.trim(),
        artist: artist.trim() || 'Unknown Artist',
        album: album.trim() || 'Unknown Album',
        year: parseInt(year, 10) || 0,
        trackNumber: parseInt(trackNum, 10) || 0,
        artworkUri: previewArt,
      });
      onDismiss();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Portal>
      <Dialog visible={!!track} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title style={styles.dialogTitle}>Edit Song Info</Dialog.Title>
        <Dialog.ScrollArea style={styles.scrollArea}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {/* Album Art Picker */}
            <View style={styles.artRow}>
              <Image
                source={displayedArt ? { uri: displayedArt } : DEFAULT_ALBUM_ART}
                style={styles.artPreview}
                resizeMode="cover"
              />
              <View style={styles.artActions}>
                <Button
                  mode="contained-tonal"
                  icon="image-edit-outline"
                  buttonColor={Colors.primaryContainer}
                  textColor={Colors.onPrimaryContainer}
                  onPress={() => void handlePickImage()}>
                  From Device
                </Button>
                <Button
                  mode="outlined"
                  compact
                  icon="web"
                  textColor={Colors.primaryBright}
                  style={{ borderColor: Colors.primary }}
                  onPress={() => setOnlinePickerOpen(true)}>
                  Search Online
                </Button>
                {displayedArt ? (
                  <Button
                    mode="text"
                    compact
                    icon="crop"
                    textColor={Colors.primaryBright}
                    onPress={() => setCropUri(displayedArt)}>
                    Crop / Adjust
                  </Button>
                ) : null}
                <Button
                  mode="text"
                  compact
                  textColor={Colors.textMuted}
                  onPress={() => setPreviewArt(null)}>
                  Reset Art
                </Button>
              </View>
            </View>

            <TextInput
              mode="outlined"
              label="Title"
              value={title}
              onChangeText={setTitle}
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <TextInput
              mode="outlined"
              label="Artist"
              value={artist}
              onChangeText={setArtist}
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <TextInput
              mode="outlined"
              label="Album"
              value={album}
              onChangeText={setAlbum}
              style={styles.input}
              outlineColor={Colors.outline}
              activeOutlineColor={Colors.primary}
              textColor={Colors.text}
            />
            <View style={styles.splitRow}>
              <TextInput
                mode="outlined"
                label="Year"
                value={year}
                keyboardType="number-pad"
                onChangeText={setYear}
                style={[styles.input, styles.half]}
                outlineColor={Colors.outline}
                activeOutlineColor={Colors.primary}
                textColor={Colors.text}
              />
              <TextInput
                mode="outlined"
                label="Track #"
                value={trackNum}
                keyboardType="number-pad"
                onChangeText={setTrackNum}
                style={[styles.input, styles.half]}
                outlineColor={Colors.outline}
                activeOutlineColor={Colors.primary}
                textColor={Colors.text}
              />
            </View>
            <Text variant="labelSmall" style={styles.note}>
              Edits are saved inside Resonance and kept safe across storage rescans.
            </Text>
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss} textColor={Colors.textMuted}>
            Cancel
          </Button>
          <Button
            mode="contained"
            loading={saving}
            disabled={!title.trim() || saving}
            onPress={() => void handleSave()}
            buttonColor={Colors.primary}
            textColor={Colors.onPrimary}>
            Save
          </Button>
        </Dialog.Actions>
      </Dialog>

      <OnlineImagePickerModal
        visible={onlinePickerOpen}
        initialQuery={album && album !== 'Unknown Album' ? `${album} ${artist}` : `${title} ${artist}`}
        quickQueries={[
          ...(album && album !== 'Unknown Album' ? [{ label: 'Album', query: `${album} ${artist}` }] : []),
          { label: 'Artist', query: artist },
          { label: 'Song', query: `${title} ${artist}` },
        ]}
        title="Search Cover Art"
        onSelect={async (img) => {
          const tempDir = new Directory(Paths.cache, 'crop_tmp');
          if (!tempDir.exists) {
            tempDir.create({ intermediates: true, idempotent: true });
          }
          const destFile = new File(tempDir, `cover_${Date.now()}.jpg`);
          const downloaded = await downloadImageWithFallback(img.fullUrl || img.thumbUrl, destFile);
          setCropUri(downloaded.uri);
        }}
        onDismiss={() => setOnlinePickerOpen(false)}
      />

      <ImageCropperModal
        visible={!!cropUri}
        imageUri={cropUri}
        title="Crop Cover Art"
        onConfirm={(croppedUri) => {
          persistCroppedArt(croppedUri);
          setCropUri(null);
        }}
        onCancel={() => setCropUri(null)}
      />
    </Portal>
  );
}

const styles = StyleSheet.create({
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    maxHeight: '86%',
  },
  dialogTitle: {
    color: Colors.text,
    fontWeight: '800',
  },
  scrollArea: {
    borderTopColor: Colors.outlineVariant,
    borderBottomColor: Colors.outlineVariant,
    paddingHorizontal: 0,
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  artRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  artPreview: {
    width: 82,
    height: 82,
    borderRadius: 14,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  artActions: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  input: {
    backgroundColor: Colors.surfaceLow,
    marginBottom: 10,
  },
  splitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  half: {
    flex: 1,
  },
  note: {
    color: Colors.textSubtle,
    marginTop: 2,
    lineHeight: 16,
  },
});
