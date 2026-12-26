import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Chip, Divider, IconButton, Surface, Switch, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EqCurveChart } from '@/components/EqCurveChart';
import { BAND_10_LABELS, ENHANCEMENT_PRESETS } from '@/constants/enhancementPresets';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';

/**
 * Full-screen Sound FX & DSP Profile tuner (dedicated route, not a popup).
 */
export default function SoundFxScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const cfg = useSettingsStore((s) => s.settings.enhancement);
  const updateEnhancement = useSettingsStore((s) => s.updateEnhancement);
  const toggleEnhance = useSettingsStore((s) => s.toggleEnhanceEnabled);
  const setCustomBand = useSettingsStore((s) => s.setCustomBand);
  const resetCustomEq = useSettingsStore((s) => s.resetCustomEq);
  const outputDevice = usePlayerStore((s) => s.outputDevice);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const activePreset = ENHANCEMENT_PRESETS.find((p) => p.id === cfg.preset) ?? ENHANCEMENT_PRESETS[0];

  const outputLabel =
    outputDevice === 'bluetooth'
      ? 'Bluetooth Audio'
      : outputDevice === 'headphones'
      ? 'Wired Headphones'
      : outputDevice === 'usb'
      ? 'USB Audio'
      : 'Phone Speakers';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" iconColor={Colors.text} onPress={() => router.back()} />
        <View style={styles.headerText}>
          <Text variant="titleLarge" style={styles.title}>
            Sound FX & EQ
          </Text>
          <Text variant="labelSmall" style={styles.subtitle}>
            Output: {outputLabel}
          </Text>
        </View>
        <Switch
          value={cfg.enabled}
          onValueChange={() => {
            void Haptics.selectionAsync();
            toggleEnhance();
          }}
          color={Colors.primary}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: currentTrackId ? 124 : Math.max(insets.bottom, 32) },
        ]}>
        {/* System audio FX stacking hint */}
        <Surface style={styles.tipCard} elevation={1}>
          <MaterialCommunityIcons name="information-outline" size={20} color={Colors.primaryBright} />
          <Text variant="bodySmall" style={styles.tipText}>
            Resonance&apos;s DSP runs inside the app <Text style={styles.tipBold}>before</Text> your device&apos;s system audio effects. Turn system enhancements <Text style={styles.tipBold}>off</Text> when tuning this profile so effects don&apos;t double-stack.
          </Text>
        </Surface>

        {/* Live Curve */}
        <EqCurveChart
          preset={cfg.preset}
          intensity={cfg.intensity}
          enabled={cfg.enabled}
          customBands10={cfg.customBands10}
          height={128}
        />

        {/* Profile Selector */}
        <Text variant="labelLarge" style={styles.sectionLabel}>
          AUDIO PROFILE
        </Text>
        <View style={styles.chipWrap}>
          {ENHANCEMENT_PRESETS.map((p) => {
            const selected = cfg.preset === p.id;
            return (
              <Chip
                key={p.id}
                selected={selected}
                showSelectedCheck={false}
                icon={p.icon}
                onPress={() => {
                  void Haptics.selectionAsync();
                  updateEnhancement({ preset: p.id });
                }}
                style={[styles.chip, selected && styles.chipSelected]}
                textStyle={[styles.chipText, selected && styles.chipTextSelected]}>
                {p.shortLabel}
              </Chip>
            );
          })}
        </View>
        <Text variant="bodySmall" style={styles.presetDesc}>
          {activePreset.description}
        </Text>

        {/* Intensity */}
        {cfg.preset !== 'custom' && (
          <View style={styles.sliderBlock}>
            <View style={styles.sliderHeader}>
              <Text variant="bodyMedium" style={styles.rowLabel}>
                Profile Strength
              </Text>
              <Text variant="labelLarge" style={styles.valueLabel}>
                {Math.round(cfg.intensity * 100)}%
              </Text>
            </View>
            <Slider
              minimumValue={0.1}
              maximumValue={1}
              step={0.05}
              value={cfg.intensity}
              minimumTrackTintColor={Colors.primary}
              maximumTrackTintColor={Colors.surfaceHighest}
              thumbTintColor={Colors.primaryBright}
              onValueChange={(v) => updateEnhancement({ intensity: v })}
            />
          </View>
        )}

        <Divider style={styles.divider} />

        {/* DSP Processing Modules */}
        <Text variant="labelLarge" style={styles.sectionLabel}>
          PROCESSING MODULES
        </Text>

        <Surface style={styles.moduleCard} elevation={1}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Spatial Stage (Virtualizer)</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Widens stereo image for a roomier, headphone-out-of-head feel
              </Text>
            </View>
            <Switch
              value={cfg.surroundEnabled}
              onValueChange={(v) => updateEnhancement({ surroundEnabled: v })}
              color={Colors.primary}
            />
          </View>
          {cfg.surroundEnabled && (
            <Slider
              minimumValue={0.1}
              maximumValue={1}
              step={0.05}
              value={cfg.surroundStrength}
              minimumTrackTintColor={Colors.primary}
              maximumTrackTintColor={Colors.surfaceHighest}
              thumbTintColor={Colors.primaryBright}
              onValueChange={(v) => updateEnhancement({ surroundStrength: v })}
            />
          )}
        </Surface>

        <Surface style={styles.moduleCard} elevation={1}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Sub-Bass Synthesis</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Controlled low-end weight with protective peak limiting
              </Text>
            </View>
            <Switch
              value={cfg.bassBoostEnabled}
              onValueChange={(v) => updateEnhancement({ bassBoostEnabled: v })}
              color={Colors.primary}
            />
          </View>
          {cfg.bassBoostEnabled && (
            <Slider
              minimumValue={0.1}
              maximumValue={1}
              step={0.05}
              value={cfg.bassBoostStrength}
              minimumTrackTintColor={Colors.primary}
              maximumTrackTintColor={Colors.surfaceHighest}
              thumbTintColor={Colors.primaryBright}
              onValueChange={(v) => updateEnhancement({ bassBoostStrength: v })}
            />
          )}
        </Surface>

        <Surface style={styles.moduleCard} elevation={1}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Dynamic Volume Leveler (MBC)</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                4-band gentle leveling to lift quiet details (off by default for maximum punch)
              </Text>
            </View>
            <Switch
              value={cfg.volumeLeveler}
              onValueChange={(v) => updateEnhancement({ volumeLeveler: v })}
              color={Colors.primary}
            />
          </View>
        </Surface>

        <Surface style={styles.moduleCard} elevation={1}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Auto-Switch for Speakers</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Uses Speaker Voicing on speakers, Balanced on earphones
              </Text>
            </View>
            <Switch
              value={cfg.autoSwitchOutput}
              onValueChange={(v) => updateEnhancement({ autoSwitchOutput: v })}
              color={Colors.primary}
            />
          </View>
        </Surface>

        {/* 10-band Custom EQ */}
        <Divider style={styles.divider} />
        <View style={styles.eqHeader}>
          <Text variant="labelLarge" style={styles.sectionLabel}>
            10-BAND GRAPHIC EQ
          </Text>
          <IconButton
            icon="restore"
            size={20}
            iconColor={Colors.primaryBright}
            onPress={resetCustomEq}
          />
        </View>
        <Surface style={styles.eqCard} elevation={1}>
          {BAND_10_LABELS.map((label, idx) => {
            const val = cfg.customBands10[idx] ?? 0;
            return (
              <View key={label} style={styles.eqBandRow}>
                <Text variant="labelSmall" style={styles.eqFreq}>
                  {label} Hz
                </Text>
                <IconButton
                  icon="minus"
                  size={15}
                  disabled={val <= -12}
                  iconColor={Colors.text}
                  containerColor={Colors.surfaceHigh}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  style={styles.eqStepBtn}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setCustomBand(idx, val - 0.5);
                  }}
                />
                <Slider
                  style={styles.eqSlider}
                  minimumValue={-12}
                  maximumValue={12}
                  step={0.5}
                  value={val}
                  minimumTrackTintColor={Colors.primary}
                  maximumTrackTintColor={Colors.surfaceHighest}
                  thumbTintColor={Colors.primaryBright}
                  onValueChange={(v) => setCustomBand(idx, v)}
                />
                <IconButton
                  icon="plus"
                  size={15}
                  disabled={val >= 12}
                  iconColor={Colors.text}
                  containerColor={Colors.surfaceHigh}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  style={styles.eqStepBtn}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setCustomBand(idx, val + 0.5);
                  }}
                />
                <Text variant="labelSmall" style={styles.eqVal}>
                  {val > 0 ? '+' : ''}
                  {val.toFixed(1)}
                </Text>
              </View>
            );
          })}
        </Surface>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 4,
    paddingRight: 16,
    paddingVertical: 6,
  },
  headerText: {
    flex: 1,
    marginLeft: 2,
  },
  title: {
    color: Colors.text,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.primaryBright,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  tipCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.surfaceLow,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    padding: 12,
    marginBottom: 14,
  },
  tipText: {
    flex: 1,
    color: Colors.textMuted,
    lineHeight: 18,
  },
  tipBold: {
    color: Colors.text,
    fontWeight: '700',
  },
  sectionLabel: {
    color: Colors.primaryBright,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginTop: 14,
    marginBottom: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: Colors.surfaceHigh,
    borderColor: Colors.outlineVariant,
    borderWidth: 1,
  },
  chipSelected: {
    backgroundColor: Colors.primaryContainer,
    borderColor: Colors.primary,
  },
  chipText: {
    color: Colors.textMuted,
    fontSize: 12.5,
  },
  chipTextSelected: {
    color: Colors.onPrimaryContainer,
    fontWeight: '700',
  },
  presetDesc: {
    color: Colors.textMuted,
    marginTop: 8,
    lineHeight: 18,
  },
  sliderBlock: {
    marginTop: 14,
  },
  sliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLabel: {
    color: Colors.text,
    fontWeight: '600',
  },
  valueLabel: {
    color: Colors.primaryBright,
    fontVariant: ['tabular-nums'],
  },
  divider: {
    backgroundColor: Colors.outlineVariant,
    marginVertical: 14,
  },
  moduleCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toggleMeta: {
    flex: 1,
    marginRight: 12,
  },
  toggleSub: {
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  eqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eqCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  eqBandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginVertical: 2,
  },
  eqFreq: {
    color: Colors.textMuted,
    width: 44,
    fontVariant: ['tabular-nums'],
  },
  eqStepBtn: {
    margin: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  eqSlider: {
    flex: 1,
  },
  eqVal: {
    color: Colors.primaryBright,
    width: 38,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
