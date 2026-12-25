import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Text } from 'react-native-paper';
import { Colors } from '@/theme/tokens';

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];

interface Props {
  /** Available first characters present in the list (case-insensitive) */
  availableLetters: Set<string>;
  onSelectLetter: (letter: string) => void;
  bottomOffset?: number;
}

export function AlphabetRail({ availableLetters, onSelectLetter, bottomOffset = 18 }: Props) {
  const railRef = useRef<React.ComponentRef<typeof View>>(null);
  const layoutRef = useRef({ y: 0, height: 1 });
  const lastLetterRef = useRef<string | null>(null);
  const [activeLetter, setActiveLetter] = useState<string | null>(null);

  const pickLetterAtY = (pageY: number) => {
    const { y, height } = layoutRef.current;
    if (height <= 0) return;
    const rel = Math.max(0, Math.min(height - 1, pageY - y));
    const idx = Math.min(LETTERS.length - 1, Math.max(0, Math.floor((rel / height) * LETTERS.length)));
    const letter = LETTERS[idx];
    if (letter !== lastLetterRef.current) {
      lastLetterRef.current = letter;
      setActiveLetter(letter);
      if (availableLetters.has(letter)) {
        void Haptics.selectionAsync();
        onSelectLetter(letter);
      }
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          railRef.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
            layoutRef.current = { y, height: Math.max(1, h) };
            pickLetterAtY(evt.nativeEvent.pageY);
          });
        },
        onPanResponderMove: (evt) => {
          pickLetterAtY(evt.nativeEvent.pageY);
        },
        onPanResponderRelease: () => {
          lastLetterRef.current = null;
          setActiveLetter(null);
        },
        onPanResponderTerminate: () => {
          lastLetterRef.current = null;
          setActiveLetter(null);
        },
      }),
    [availableLetters, onSelectLetter]
  );

  return (
    <>
      {activeLetter && (
        <View style={styles.bubbleWrap} pointerEvents="none">
          <View style={styles.bubble}>
            <Text variant="headlineMedium" style={styles.bubbleText}>
              {activeLetter}
            </Text>
          </View>
        </View>
      )}
      <View
        ref={railRef}
        style={[styles.rail, { bottom: bottomOffset }]}
        {...panResponder.panHandlers}>
        {LETTERS.map((letter) => {
          const hasItems = availableLetters.has(letter);
          const isActive = activeLetter === letter;
          return (
            <View key={letter} style={styles.letterSlot}>
              <Text
                style={[
                  styles.letter,
                  hasItems ? styles.letterAvailable : styles.letterEmpty,
                  isActive && styles.letterActive,
                ]}>
                {letter}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  rail: {
    position: 'absolute',
    right: 2,
    top: 4,
    width: 22,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    zIndex: 20,
  },
  letterSlot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  letter: {
    fontSize: 9.5,
    fontWeight: '700',
    lineHeight: 11,
  },
  letterAvailable: {
    color: Colors.primaryBright,
  },
  letterEmpty: {
    color: 'rgba(138, 154, 178, 0.28)',
  },
  letterActive: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  bubbleWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  bubble: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(76, 155, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 10,
  },
  bubbleText: {
    color: '#000000',
    fontWeight: '900',
  },
});
