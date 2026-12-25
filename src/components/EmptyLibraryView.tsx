import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { ResonanceLogo } from './ResonanceLogo';
import { ResonanceAudio } from '../../modules/resonance-audio';
import { useLibraryStore } from '@/store/useLibraryStore';
import { Colors } from '@/theme/tokens';

export function EmptyLibraryView() {
  const hasPermission = useLibraryStore((s) => s.hasPermission);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const ensurePermissionAndScan = useLibraryStore((s) => s.ensurePermissionAndScan);
  const scanAllStorage = useLibraryStore((s) => s.scanAllStorage);

  const isExpoGoOrWeb = !ResonanceAudio.isAvailable;

  return (
    <View style={styles.container}>
      <ResonanceLogo size={108} rounded />
      <Text variant="headlineSmall" style={styles.title}>
        {isExpoGoOrWeb
          ? 'Development Build Required'
          : !hasPermission
          ? 'Scan Your Offline Music'
          : 'No Music Files Found'}
      </Text>
      <Text variant="bodyMedium" style={styles.body}>
        {isExpoGoOrWeb
          ? 'Resonance uses a custom native Kotlin module for MediaStore scanning, Media3 background playback, and Windows/Dolby-style DynamicsProcessing audio enhancement.'
          : !hasPermission
          ? 'Grant audio storage access so Resonance can automatically discover every song across internal storage and SD cards — 100% offline.'
          : 'Add MP3, FLAC, M4A, OGG, or WAV files to your device, adjust the minimum clip length in Settings, or pick a hidden .nomedia folder.'}
      </Text>
      {!isExpoGoOrWeb && (
        <Button
          mode="contained"
          loading={isScanning}
          icon={hasPermission ? 'refresh' : 'folder-music-outline'}
          onPress={() => {
            if (hasPermission) {
              void scanAllStorage();
            } else {
              void ensurePermissionAndScan(true);
            }
          }}
          buttonColor={Colors.primary}
          textColor={Colors.onPrimary}
          style={styles.button}>
          {hasPermission ? 'Rescan Storage' : 'Allow & Scan All Storage'}
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
  },
  title: {
    color: Colors.text,
    fontWeight: '800',
    marginTop: 24,
    textAlign: 'center',
  },
  body: {
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 22,
  },
  button: {
    marginTop: 24,
    borderRadius: 16,
    paddingHorizontal: 8,
  },
});
