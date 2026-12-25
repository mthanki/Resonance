import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { exportBackupData, importBackupData, type ResonanceBackupPayload } from '@/db/database';

export async function exportResonanceBackup(): Promise<string> {
  const payload = await exportBackupData();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `resonance-backup-${stamp}.json`;
  const file = new File(Paths.cache, fileName);
  if (file.exists) {
    file.delete();
  }
  file.create();
  file.write(JSON.stringify(payload, null, 2));

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Export Resonance Backup',
    });
  }
  return file.uri;
}

export async function importResonanceBackup(): Promise<{
  cancelled: boolean;
  restoredStats: number;
  restoredPlaylists: number;
}> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', '*/*'],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) {
    return { cancelled: true, restoredStats: 0, restoredPlaylists: 0 };
  }
  const picked = new File(result.assets[0].uri);
  const raw = await picked.text();
  const parsed = JSON.parse(raw) as ResonanceBackupPayload;
  if (!parsed || parsed.version !== 1) {
    throw new Error('Invalid Resonance backup file format.');
  }
  const res = await importBackupData(parsed);
  return { cancelled: false, ...res };
}
