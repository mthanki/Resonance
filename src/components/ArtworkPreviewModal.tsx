import React from 'react';
import { Dimensions, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/theme/tokens';

const DEFAULT_ART = require('@/assets/images/default-album-art.png');
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

interface Props {
  visible: boolean;
  artworkUri?: string | null;
  title?: string;
  subtitle?: string;
  onDismiss: () => void;
}

export function ArtworkPreviewModal({ visible, artworkUri, title, subtitle, onDismiss }: Props) {
  const insets = useSafeAreaInsets();
  const maxSize = Math.min(SCREEN_W - 28, SCREEN_H - 180);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="close" size={28} iconColor="#FFFFFF" onPress={onDismiss} />
        </View>
        <View style={styles.center}>
          <Image
            source={artworkUri ? { uri: artworkUri } : DEFAULT_ART}
            style={{ width: maxSize, height: maxSize, borderRadius: 18 }}
            resizeMode="contain"
          />
          {!!title && (
            <Text variant="titleMedium" numberOfLines={2} style={styles.title}>
              {title}
            </Text>
          )}
          {!!subtitle && (
            <Text variant="bodySmall" numberOfLines={1} style={styles.sub}>
              {subtitle}
            </Text>
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    right: 8,
    zIndex: 10,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '700',
    marginTop: 18,
    textAlign: 'center',
  },
  sub: {
    color: Colors.textMuted,
    marginTop: 4,
    textAlign: 'center',
  },
});
