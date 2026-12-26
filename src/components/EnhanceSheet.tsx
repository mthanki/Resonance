import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { Button, Chip, Divider, IconButton, Modal, Portal, Switch, Text } from 'react-native-paper';
import { EqCurveChart } from './EqCurveChart';
import { BAND_10_LABELS, ENHANCEMENT_PRESETS } from '@/constants/enhancementPresets';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Colors } from '@/theme/tokens';

/**
 * Full control sheet for Resonance's multi-stage audio DSP chain.
 */
export function EnhanceSheet() {
  const visible = useSettingsStore((s) => s.enhanceSheetOpen);
  const setOpen = useSettingsStore((s) => s.setEnhanceSheetOpen);
  const cfg = useSettingsStore((s) => s.settings.enhancement);
  const updateEnhancement = useSettingsStore((s) => s.updateEnhancement);
  const toggleEnhance = useSettingsStore((s) => s.toggleEnhanceEnabled);
  const setCustomBand = useSettingsStore((s) => s.setCustomBand);
  const resetCustomEq = useSettingsStore((s) => s.resetCustomEq);
  const outputDevice = usePlayerStore((s) => s.outputDevice);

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
    <Portal>
      <Modal
        visible={visible}
        onDismiss={() => setOpen(false)}
        contentContainerStyle={styles.modalCard}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text variant="titleLarge" style={styles.title}>
                Sound Enhance
              </Text>
              <Text variant="bodySmall" style={styles.subtitle}>
                20-band EQ • MBC Leveler • Peak Limiter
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

          <View style={styles.outputRow}>
            <MaterialCommunityIcons
              name={outputDevice === 'speaker' ? 'speaker' : outputDevice === 'bluetooth' ? 'bluetooth-audio' : 'headphones'}
              size={16}
              color={Colors.primaryBright}
            />
            <Text variant="labelSmall" style={styles.outputText}>
              Output: {outputLabel}
              {cfg.autoSwitchOutput && outputDevice === 'speaker' && cfg.preset === 'headphone_balanced'
                ? ' (Auto: Speaker Voicing)'
                : ''}
            </Text>
          </View>

          {/* Live Curve */}
          <EqCurveChart
            preset={cfg.preset}
            intensity={cfg.intensity}
            enabled={cfg.enabled}
            customBands10={cfg.customBands10}
          />

          {/* Preset Selector */}
          <Text variant="labelLarge" style={styles.sectionLabel}>
            Profile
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

          {/* Master Intensity */}
          {cfg.preset !== 'custom' && (
            <View style={styles.sliderBlock}>
              <View style={styles.sliderHeader}>
                <Text variant="bodyMedium" style={styles.rowLabel}>
                  Enhancement Intensity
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

          {/* DSP processing sub-toggles */}
          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Volume Leveler</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Gentle compression to balance quiet & loud tracks
              </Text>
            </View>
            <Switch
              value={cfg.volumeLeveler}
              onValueChange={(v) => updateEnhancement({ volumeLeveler: v })}
              color={Colors.primary}
            />
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Surround Virtualizer</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Widens stereo stage like Movie / Dynamic mode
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

          <View style={styles.toggleRow}>
            <View style={styles.toggleMeta}>
              <Text variant="bodyMedium" style={styles.rowLabel}>Bass Boost</Text>
              <Text variant="bodySmall" style={styles.toggleSub}>
                Extra sub-bass punch with protective peak limiting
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

          {/* 10-band Custom EQ */}
          {cfg.preset === 'custom' && (
            <>
              <Divider style={styles.divider} />
              <View style={styles.sliderHeader}>
                <Text variant="labelLarge" style={styles.sectionLabel}>
                  10-Band Equalizer (dB)
                </Text>
                <IconButton
                  icon="restore"
                  size={18}
                  iconColor={Colors.primaryBright}
                  onPress={resetCustomEq}
                />
              </View>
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
            </>
          )}

          <Button
            mode="contained"
            onPress={() => setOpen(false)}
            buttonColor={Colors.primary}
            textColor={Colors.onPrimary}
            style={styles.doneBtn}>
            Done
          </Button>
        </ScrollView>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modalCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 14,
    marginVertical: 32,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  scrollContent: {
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerLeft: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    color: Colors.text,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.textMuted,
    marginTop: 2,
  },
  outputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  outputText: {
    color: Colors.primaryBright,
  },
  sectionLabel: {
    color: Colors.text,
    marginTop: 14,
    marginBottom: 8,
    fontWeight: '700',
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 7,
  },
  toggleMeta: {
    flex: 1,
    marginRight: 12,
  },
  toggleSub: {
    color: Colors.textMuted,
    marginTop: 2,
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
  doneBtn: {
    marginTop: 18,
    borderRadius: 14,
  },
});
