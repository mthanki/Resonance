import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import Svg, { Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import type { EnhancementPreset } from '../../modules/resonance-audio';
import { getPresetCurve20Db } from '@/constants/enhancementPresets';
import { Colors } from '@/theme/tokens';

interface Props {
  preset: EnhancementPreset;
  intensity: number;
  enabled: boolean;
  customBands10: number[];
  height?: number;
}

/**
 * Live 20-band frequency response visualizer for Resonance's Dolby/Windows-inspired DSP.
 */
export function EqCurveChart({ preset, intensity, enabled, customBands10, height = 112 }: Props) {
  const width = 320;
  const padX = 10;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const baseCurve = getPresetCurve20Db(preset, customBands10);
  const effective = baseCurve.map((db) => {
    if (!enabled) return 0;
    return preset === 'custom' ? db : db * intensity;
  });

  const maxDb = 10;
  const points = effective.map((db, i) => {
    const x = padX + (i / 19) * innerW;
    const clamped = Math.max(-maxDb, Math.min(maxDb, db));
    const y = midY - (clamped / maxDb) * (innerH / 2);
    return { x, y };
  });

  const buildSmoothPath = () => {
    if (points.length === 0) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    return d;
  };

  const linePath = buildSmoothPath();
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${midY.toFixed(1)} L ${points[0].x.toFixed(1)} ${midY.toFixed(1)} Z`;

  return (
    <View style={styles.container}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={Colors.primary} stopOpacity={enabled ? 0.38 : 0.08} />
            <Stop offset="1" stopColor={Colors.primaryDeep} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        {/* Subtle horizontal dB grid lines */}
        <Line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke={Colors.outlineVariant} strokeWidth="1" strokeDasharray="3,4" />
        <Line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke={Colors.outline} strokeWidth="1" />
        <Line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke={Colors.outlineVariant} strokeWidth="1" strokeDasharray="3,4" />

        <Path d={areaPath} fill="url(#eqFill)" />
        <Path
          d={linePath}
          stroke={enabled ? Colors.primaryBright : Colors.textSubtle}
          strokeWidth="2.6"
          fill="none"
          strokeLinecap="round"
        />
      </Svg>
      <View style={styles.freqRow}>
        {['47 Hz', '234 Hz', '1 kHz', '4.7 kHz', '19.7 kHz'].map((lbl) => (
          <Text key={lbl} variant="labelSmall" style={styles.freqLabel}>
            {lbl}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surfaceLowest,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    paddingTop: 6,
    paddingBottom: 8,
    paddingHorizontal: 6,
  },
  freqRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginTop: 2,
  },
  freqLabel: {
    color: Colors.textSubtle,
    fontSize: 10,
  },
});
