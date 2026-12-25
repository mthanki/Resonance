import React from 'react';
import { StyleSheet } from 'react-native';
import { Button, Dialog, Portal, RadioButton, Text } from 'react-native-paper';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Colors } from '@/theme/tokens';
import { formatSleepTimer } from '@/utils/format';

const PRESET_MINUTES = [0, 10, 15, 30, 45, 60, 90];

interface Props {
  visible: boolean;
  onDismiss: () => void;
}

export function SleepTimerDialog({ visible, onDismiss }: Props) {
  const remaining = usePlayerStore((s) => s.sleepTimerSeconds);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title style={styles.title}>Sleep Timer</Dialog.Title>
        <Dialog.Content>
          {remaining > 0 && (
            <Text variant="labelLarge" style={styles.active}>
              Stopping playback in {formatSleepTimer(remaining)}
            </Text>
          )}
          <RadioButton.Group
            value="0"
            onValueChange={(v) => {
              setSleepTimer(Number(v));
              onDismiss();
            }}>
            {PRESET_MINUTES.map((m) => (
              <RadioButton.Item
                key={m}
                label={m === 0 ? 'Off' : `${m} minutes`}
                value={String(m)}
                color={Colors.primary}
                labelStyle={styles.label}
              />
            ))}
          </RadioButton.Group>
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} textColor={Colors.textMuted}>
            Close
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.outlineVariant,
  },
  title: {
    color: Colors.text,
  },
  active: {
    color: Colors.primaryBright,
    marginBottom: 8,
  },
  label: {
    color: Colors.text,
  },
});
