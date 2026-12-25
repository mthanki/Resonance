import { PermissionsAndroid, Platform } from 'react-native';

export async function requestAudioStoragePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;

  try {
    const sdk = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
    const audioPerm =
      sdk >= 33
        ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO
        : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;

    const already = await PermissionsAndroid.check(audioPerm);
    if (already) {
      // Also quietly ask notification permission on Android 13+ for playback controls
      if (sdk >= 33) {
        const hasNotif = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (!hasNotif) {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
      }
      return true;
    }

    const perms =
      sdk >= 33
        ? [PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO, PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS]
        : [PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE];

    const results = await PermissionsAndroid.requestMultiple(perms);
    return results[audioPerm] === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function checkAudioStoragePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const sdk = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
    const audioPerm =
      sdk >= 33
        ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO
        : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
    return await PermissionsAndroid.check(audioPerm);
  } catch {
    return false;
  }
}
