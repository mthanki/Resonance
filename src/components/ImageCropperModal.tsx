import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Dimensions, Modal, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { Button, IconButton, Text } from 'react-native-paper';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/theme/tokens';

const { width: SCREEN_W } = Dimensions.get('window');
const CROP_SIZE = Math.min(SCREEN_W - 40, 340);
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const MAX_PREVIEW_PX = 2048;
const MAX_OUTPUT_PX = 1024;

interface Props {
  visible: boolean;
  imageUri: string | null;
  title?: string;
  onConfirm: (croppedUri: string) => Promise<void> | void;
  onCancel: () => void;
}

export function ImageCropperModal({
  visible,
  imageUri,
  title = 'Crop & Adjust Image',
  onConfirm,
  onCancel,
}: Props) {
  const insets = useSafeAreaInsets();
  const [displayUri, setDisplayUri] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ width: number; height: number } | null>(null);
  const [zoomUi, setZoomUi] = useState(1);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const imgW = useSharedValue(1);
  const imgH = useSharedValue(1);
  const zoom = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);

  const startZoom = useSharedValue(1);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);

  const resetTransform = useCallback(() => {
    zoom.set(1);
    tx.set(0);
    ty.set(0);
    setZoomUi(1);
  }, [zoom, tx, ty]);

  // Normalize once through ImageManipulator so EXIF orientation is baked in
  // and imgSize matches the exact pixel dimensions CropTransformer will crop
  // (prevents Android Fresco/dp downsampling mismatches that crop the corner).
  useEffect(() => {
    if (!visible || !imageUri) {
      setDisplayUri(null);
      setImgSize(null);
      return;
    }

    setDisplayUri(null);
    setImgSize(null);
    setErrorMsg(null);
    resetTransform();

    let active = true;
    (async () => {
      let context: ReturnType<typeof ImageManipulator.manipulate> | null = null;
      try {
        let sourceUri = imageUri;
        if (!sourceUri.startsWith('file://') && !sourceUri.startsWith('content://')) {
          sourceUri = new File(imageUri).uri;
        }
        context = ImageManipulator.manipulate(sourceUri, {
          maxWidth: MAX_PREVIEW_PX,
          maxHeight: MAX_PREVIEW_PX,
        });
        const rendered = await context.renderAsync();
        try {
          const saved = await rendered.saveAsync({
            format: SaveFormat.JPEG,
            compress: 0.95,
          });
          if (!active) return;
          imgW.set(saved.width);
          imgH.set(saved.height);
          setImgSize({ width: saved.width, height: saved.height });
          setDisplayUri(saved.uri);
        } finally {
          rendered.release();
        }
      } catch (e) {
        if (!active) return;
        setErrorMsg(e instanceof Error ? e.message : 'Could not load image for cropping');
      } finally {
        context?.release();
      }
    })();

    return () => {
      active = false;
    };
  }, [visible, imageUri, imgW, imgH, resetTransform]);

  const applyClampedTransform = (nextTx: number, nextTy: number, nextZoom: number) => {
    'worklet';
    const w = imgW.value;
    const h = imgH.value;
    const baseScale = Math.max(CROP_SIZE / w, CROP_SIZE / h);
    const dispW = w * baseScale * nextZoom;
    const dispH = h * baseScale * nextZoom;
    const maxTx = Math.max(0, (dispW - CROP_SIZE) / 2);
    const maxTy = Math.max(0, (dispH - CROP_SIZE) / 2);
    tx.set(Math.max(-maxTx, Math.min(maxTx, nextTx)));
    ty.set(Math.max(-maxTy, Math.min(maxTy, nextTy)));
    zoom.set(nextZoom);
  };

  const panGesture = Gesture.Pan()
    .onStart(() => {
      startTx.set(tx.value);
      startTy.set(ty.value);
    })
    .onUpdate((e) => {
      applyClampedTransform(startTx.value + e.translationX, startTy.value + e.translationY, zoom.value);
    });

  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      startZoom.set(zoom.value);
      startTx.set(tx.value);
      startTy.set(ty.value);
    })
    .onUpdate((e) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, startZoom.value * e.scale));
      const ratio = nextZoom / Math.max(0.01, startZoom.value);
      applyClampedTransform(startTx.value * ratio, startTy.value * ratio, nextZoom);
    })
    .onEnd(() => {
      runOnJS(setZoomUi)(zoom.value);
    });

  const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture);

  const handleSliderChange = (val: number) => {
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, val));
    setZoomUi(nextZoom);
    const w = imgW.value;
    const h = imgH.value;
    const baseScale = Math.max(CROP_SIZE / w, CROP_SIZE / h);
    const prevZoom = zoom.value;
    const ratio = nextZoom / Math.max(0.01, prevZoom);
    const dispW = w * baseScale * nextZoom;
    const dispH = h * baseScale * nextZoom;
    const maxTx = Math.max(0, (dispW - CROP_SIZE) / 2);
    const maxTy = Math.max(0, (dispH - CROP_SIZE) / 2);
    tx.set(Math.max(-maxTx, Math.min(maxTx, tx.value * ratio)));
    ty.set(Math.max(-maxTy, Math.min(maxTy, ty.value * ratio)));
    zoom.set(nextZoom);
  };

  const baseW = imgSize ? imgSize.width * Math.max(CROP_SIZE / imgSize.width, CROP_SIZE / imgSize.height) : CROP_SIZE;
  const baseH = imgSize ? imgSize.height * Math.max(CROP_SIZE / imgSize.width, CROP_SIZE / imgSize.height) : CROP_SIZE;

  const imageAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: zoom.value },
    ],
  }));

  const handleConfirm = async () => {
    if (!displayUri || !imgSize || saving) return;
    setSaving(true);
    setErrorMsg(null);
    let context: ReturnType<typeof ImageManipulator.manipulate> | null = null;
    try {
      const w = imgSize.width;
      const h = imgSize.height;
      const currZoom = zoom.value;
      const currTx = tx.value;
      const currTy = ty.value;
      const baseScale = Math.max(CROP_SIZE / w, CROP_SIZE / h);
      const dispW = w * baseScale * currZoom;
      const dispH = h * baseScale * currZoom;

      const imgLeft = (CROP_SIZE - dispW) / 2 + currTx;
      const imgTop = (CROP_SIZE - dispH) / 2 + currTy;
      const pxPerDisp = w / dispW;

      const rawSize = CROP_SIZE * pxPerDisp;
      const cropW = Math.max(1, Math.min(w, Math.round(rawSize)));
      const cropH = Math.max(1, Math.min(h, Math.round(rawSize)));
      const originX = Math.max(0, Math.min(w - cropW, Math.round(-imgLeft * pxPerDisp)));
      const originY = Math.max(0, Math.min(h - cropH, Math.round(-imgTop * pxPerDisp)));

      // If image is already square and untouched, skip redundant crop
      const isNoOpCrop = originX === 0 && originY === 0 && cropW === w && cropH === h;
      if (isNoOpCrop && w <= MAX_OUTPUT_PX && h <= MAX_OUTPUT_PX) {
        await onConfirm(displayUri);
        return;
      }

      context = ImageManipulator.manipulate(displayUri);
      if (!isNoOpCrop) {
        context.crop({ originX, originY, width: cropW, height: cropH });
      }
      if (cropW > MAX_OUTPUT_PX || cropH > MAX_OUTPUT_PX) {
        context.resize({ width: MAX_OUTPUT_PX, height: MAX_OUTPUT_PX });
      }

      const rendered = await context.renderAsync();
      try {
        const result = await rendered.saveAsync({
          format: SaveFormat.JPEG,
          compress: 0.9,
        });
        await onConfirm(result.uri);
      } finally {
        rendered.release();
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to crop image');
    } finally {
      context?.release();
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onCancel}>
      <GestureHandlerRootView style={styles.root}>
        <View
          style={[
            styles.inner,
            { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) },
          ]}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <IconButton icon="close" iconColor="#FFFFFF" onPress={onCancel} />
            <Text variant="titleMedium" style={styles.topTitle}>
              {title}
            </Text>
            <Button compact textColor={Colors.primaryBright} onPress={resetTransform}>
              Reset
            </Button>
          </View>

          <Text variant="labelSmall" style={styles.hint}>
            Drag to reposition • Pinch or slide to zoom
          </Text>

          {/* Square Crop Viewport */}
          <View style={styles.viewportOuter}>
            <View style={[styles.viewport, { width: CROP_SIZE, height: CROP_SIZE }]}>
              {displayUri && imgSize ? (
                <GestureDetector gesture={composedGesture}>
                  <Animated.View style={[styles.imageStage, { width: CROP_SIZE, height: CROP_SIZE }]}>
                    <Animated.Image
                      source={{ uri: displayUri }}
                      resizeMode="stretch"
                      style={[
                        {
                          position: 'absolute',
                          width: baseW,
                          height: baseH,
                          left: (CROP_SIZE - baseW) / 2,
                          top: (CROP_SIZE - baseH) / 2,
                        },
                        imageAnimStyle,
                      ]}
                    />
                  </Animated.View>
                </GestureDetector>
              ) : null}

              {!imgSize && !errorMsg && (
                <View style={styles.loadingOverlay} pointerEvents="none">
                  <ActivityIndicator color={Colors.primary} size="large" />
                </View>
              )}

              {/* Subtle rule-of-thirds crop grid */}
              <View style={styles.gridOverlay} pointerEvents="none">
                <View style={[styles.gridLineH, { top: '33.33%' }]} />
                <View style={[styles.gridLineH, { top: '66.66%' }]} />
                <View style={[styles.gridLineV, { left: '33.33%' }]} />
                <View style={[styles.gridLineV, { left: '66.66%' }]} />
              </View>
            </View>
          </View>

          {/* Zoom Slider */}
          <View style={styles.sliderWrap}>
            <IconButton
              icon="magnify-minus-outline"
              size={20}
              iconColor={Colors.textMuted}
              onPress={() => handleSliderChange(zoom.value - 0.25)}
            />
            <Slider
              style={styles.slider}
              minimumValue={MIN_ZOOM}
              maximumValue={MAX_ZOOM}
              step={0.01}
              value={zoomUi}
              onValueChange={handleSliderChange}
              minimumTrackTintColor={Colors.primaryBright}
              maximumTrackTintColor="rgba(255,255,255,0.22)"
              thumbTintColor="#FFFFFF"
            />
            <IconButton
              icon="magnify-plus-outline"
              size={20}
              iconColor={Colors.textMuted}
              onPress={() => handleSliderChange(zoom.value + 0.25)}
            />
          </View>

          {errorMsg && (
            <Text variant="labelSmall" style={styles.errorText}>
              {errorMsg}
            </Text>
          )}

          {/* Actions */}
          <View style={styles.actions}>
            <Button
              mode="outlined"
              textColor={Colors.textMuted}
              style={styles.actionBtn}
              onPress={onCancel}
              disabled={saving}>
              Cancel
            </Button>
            <Button
              mode="contained"
              icon="crop"
              loading={saving}
              disabled={!imgSize || saving}
              buttonColor={Colors.primary}
              textColor={Colors.onPrimary}
              style={styles.actionBtn}
              onPress={() => void handleConfirm()}>
              Apply Crop
            </Button>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  inner: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  hint: {
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  viewportOuter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewport: {
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    backgroundColor: '#111111',
  },
  imageStage: {
    position: 'relative',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  gridOverlay: {
    ...StyleSheet.absoluteFill,
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  sliderWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  slider: {
    flex: 1,
    height: 36,
  },
  errorText: {
    color: '#FF7070',
    textAlign: 'center',
    marginBottom: 8,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    paddingBottom: 6,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 14,
  },
});
