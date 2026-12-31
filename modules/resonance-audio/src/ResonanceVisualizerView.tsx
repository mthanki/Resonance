import { requireNativeViewManager } from 'expo-modules-core';
import type React from 'react';
import type { ViewProps } from 'react-native';

export interface ResonanceVisualizerViewProps extends ViewProps {
  active: boolean;
  isPlaying: boolean;
  styleIndex: number;
  syncOffsetMs?: number;
  colors: string[]; // [primary, secondary, tertiary, accent]
}

export const NativeResonanceVisualizerView: React.ComponentType<ResonanceVisualizerViewProps> =
  requireNativeViewManager('ResonanceAudio');
