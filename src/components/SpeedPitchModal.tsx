import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { Button, Chip, Modal, Portal, Text } from 'react-native-paper';
import { ResonanceAudio } from '../../modules/resonance-audio';
import { Colors } from '@/theme/tokens';

const REVERB_PRESETS = [
  { id: 0, label: 'Off' },
  { id: 1, label: 'Small Room' },
  { id: 3, label: 'Large Room' },
  { id: 5, label: 'Hall' },
  { id: 6, label: 'Plate' },
];

interface Props {
  visible: boolean;
  onDismiss: () => void;
}

export function SpeedPitchModal({ visible, onDismiss }: Props) {
  const [speed, setSpeed] = useState(1.0);
  const [pitch, setPitch] = useState(1.0);
  const [reverb, setReverb] = useState(0);
  const [crossfade, setCrossfade] = useState(0);

  const applySpeedPitch = (s: number, p: number) => {
    setSpeed(s);
    setPitch(p);
    ResonanceAudio.setPlaybackSpeedPitch(s, p);
  };

  const applyReverb = (id: number) => {
    setReverb(id);
    ResonanceAudio.setReverbPreset(id);
  };

  const applyCrossfade = (sec: number) => {
    setCrossfade(sec);
    ResonanceAudio.setCrossfadeSeconds(sec);
  };

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={styles.sheet}>
        <Text variant="titleLarge" style={styles.title}>
          Speed, Pitch & Effects
        </Text>

        {/* One-tap presets */}
        <View style={styles.presetRow}>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              applySpeedPitch(1.0, 1.0);
              applyReverb(0);
            }}>
            Normal
          </Chip>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              applySpeedPitch(0.84, 0.88);
              applyReverb(5);
            }}>
            Slowed + Reverb
          </Chip>
          <Chip
            compact
            style={styles.chip}
            textStyle={styles.chipText}
            onPress={() => {
              applySpeedPitch(1.22, 1.16);
              applyReverb(0);
            }}>
            Nightcore
          </Chip>
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Playback Speed</Text>
          <Text style={styles.val}>{speed.toFixed(2)}×</Text>
        </View>
        <Slider
          minimumValue={0.5}
          maximumValue={1.8}
          step={0.02}
          value={speed}
          minimumTrackTintColor="#FFFFFF"
          maximumTrackTintColor="#333333"
          thumbTintColor="#FFFFFF"
          onValueChange={(v) => applySpeedPitch(v, pitch)}
        />

        <View style={styles.row}>
          <Text style={styles.label}>Pitch</Text>
          <Text style={styles.val}>{pitch.toFixed(2)}×</Text>
        </View>
        <Slider
          minimumValue={0.6}
          maximumValue={1.5}
          step={0.02}
          value={pitch}
          minimumTrackTintColor="#FFFFFF"
          maximumTrackTintColor="#333333"
          thumbTintColor="#FFFFFF"
          onValueChange={(v) => applySpeedPitch(speed, v)}
        />

        <Text style={[styles.label, { marginTop: 10, marginBottom: 6 }]}>Reverb Room</Text>
        <View style={styles.presetRow}>
          {REVERB_PRESETS.map((r) => (
            <Chip
              key={r.id}
              compact
              selected={reverb === r.id}
              style={[styles.chip, reverb === r.id && styles.chipActive]}
              textStyle={[styles.chipText, reverb === r.id && { color: '#000000', fontWeight: '700' }]}
              onPress={() => applyReverb(r.id)}>
              {r.label}
            </Chip>
          ))}
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Crossfade Duration</Text>
          <Text style={styles.val}>{crossfade === 0 ? 'Off' : `${crossfade}s`}</Text>
        </View>
        <Slider
          minimumValue={0}
          maximumValue={8}
          step={1}
          value={crossfade}
          minimumTrackTintColor="#FFFFFF"
          maximumTrackTintColor="#333333"
          thumbTintColor="#FFFFFF"
          onSlidingComplete={(v) => applyCrossfade(Math.round(v))}
        />

        <Button
          mode="contained"
          buttonColor="#FFFFFF"
          textColor="#000000"
          style={styles.doneBtn}
          onPress={onDismiss}>
          Done
        </Button>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: '#121212',
    marginHorizontal: 16,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: '#262626',
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '800',
    marginBottom: 12,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    backgroundColor: '#222222',
  },
  chipActive: {
    backgroundColor: '#FFFFFF',
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  label: {
    color: '#CCCCCC',
    fontWeight: '600',
  },
  val: {
    color: Colors.primaryBright,
    fontWeight: '700',
  },
  doneBtn: {
    marginTop: 14,
    borderRadius: 16,
  },
});
