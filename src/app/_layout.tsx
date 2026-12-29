import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Image, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider, Snackbar } from 'react-native-paper';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResonanceAudio } from '../../modules/resonance-audio';
import { ExpandablePlayer } from '@/components/ExpandablePlayer';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUiStore } from '@/store/useUiStore';
import { Colors, resonancePaperTheme } from '@/theme/tokens';
import { TAB_BAR_BOTTOM_MARGIN, TAB_BAR_HEIGHT } from './(tabs)/_layout';

void SplashScreen.preventAutoHideAsync();

function MorphingPlayerHost() {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const tabBarHidden = useUiStore((s) => s.tabBarHidden);
  // Hide the mini player completely inside Drive / Big Buttons Mode so nothing blocks the huge controls
  if ((segments[0] as string) === 'drive') return null;
  const inTabs = segments[0] === '(tabs)';
  const inLibrary = inTabs && (segments[1] as string | undefined) === 'library';
  const showTabBar = inTabs && !(tabBarHidden && inLibrary);
  // When tab bar is visible: flush on top of it (zero gap).
  // When tab bar is hidden / on stack screens: flush to absolute bottom edge with taller safe-area fill!
  const dockBottom = showTabBar ? TAB_BAR_HEIGHT + Math.max(insets.bottom, 10) : 0;
  const miniBottomInset = showTabBar ? 0 : Math.max(insets.bottom, 14);

  return <ExpandablePlayer dockBottom={dockBottom} miniBottomInset={miniBottomInset} />;
}

function PlaybackErrorSnackbar() {
  const insets = useSafeAreaInsets();
  const playbackError = usePlayerStore((s) => s.playbackError);
  const clearPlaybackError = usePlayerStore((s) => s.clearPlaybackError);
  return (
    <Snackbar
      visible={!!playbackError}
      onDismiss={clearPlaybackError}
      duration={4500}
      action={{ label: 'OK', onPress: clearPlaybackError, textColor: Colors.primaryBright }}
      style={{
        backgroundColor: '#1E1E1E',
        marginBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 12) + 72,
        borderRadius: 12,
      }}>
      {playbackError ?? ''}
    </Snackbar>
  );
}

function StartupRevealOverlay({ visible, onDone }: { visible: boolean; onDone: () => void }) {
  const opacity = useSharedValue(1);
  const scale = useSharedValue(0.76);

  useEffect(() => {
    if (!visible) return;
    scale.value = withSequence(
      withTiming(1.06, { duration: 360, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: 180, easing: Easing.inOut(Easing.quad) })
    );
    const timer = setTimeout(() => {
      opacity.value = withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) });
      setTimeout(onDone, 340);
    }, 520);
    return () => clearTimeout(timer);
  }, [visible, opacity, scale, onDone]);

  const wrapStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: '#000000',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999,
        },
        wrapStyle,
      ]}>
      <Animated.View style={iconStyle}>
        <Image
          source={require('@/assets/images/resonance-r-logo.png')}
          style={{ width: 120, height: 120 }}
          resizeMode="contain"
        />
      </Animated.View>
    </Animated.View>
  );
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [showSplashAnim, setShowSplashAnim] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await useSettingsStore.getState().hydrate();
        await useLibraryStore.getState().loadFromDb();
        const hasPerm = useLibraryStore.getState().hasPermission;
        if (hasPerm) {
          ResonanceAudio.startLibraryObserver();
          void useLibraryStore.getState().scanAllStorage();
        }
        if (ResonanceAudio.isAvailable) {
          usePlayerStore.getState().handleNativeSnapshot(ResonanceAudio.getPlaybackState());
        }
      } finally {
        if (mounted) {
          setReady(true);
          void SplashScreen.hideAsync();
        }
      }
    })();

    const subs = [
      ResonanceAudio.addListener('onPlaybackState', (snapshot) => {
        usePlayerStore.getState().handleNativeSnapshot(snapshot);
      }),
      ResonanceAudio.addListener('onTrackTransition', (evt) => {
        usePlayerStore.getState().handleTrackTransition(evt.trackId, evt.index, evt.reason);
      }),
      ResonanceAudio.addListener('onLibraryChanged', () => {
        void useLibraryStore.getState().scanAllStorage();
      }),
      ResonanceAudio.addListener('onOutputDeviceChanged', (evt) => {
        usePlayerStore.getState().setOutputDevice(evt.outputDevice);
      }),
      ResonanceAudio.addListener('onSleepTimerTick', (evt) => {
        usePlayerStore.getState().setSleepTimerSeconds(evt.remainingSeconds);
      }),
      ResonanceAudio.addListener('onPlaybackError', (evt) => {
        usePlayerStore.getState().handlePlaybackError(evt.message);
      }),
    ];

    return () => {
      mounted = false;
      subs.forEach((s) => s.remove());
      ResonanceAudio.stopLibraryObserver();
    };
  }, []);

  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: Colors.background }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background }}>
      <SafeAreaProvider>
        <PaperProvider theme={resonancePaperTheme}>
          <StatusBar style="light" />
          <View style={{ flex: 1 }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: Colors.background },
                animation: 'slide_from_right',
              }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="playlist/[id]" />
              <Stack.Screen name="collection" />
              <Stack.Screen name="sound-fx" options={{ animation: 'fade_from_bottom' }} />
              <Stack.Screen name="duplicates" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="artist-info" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="drive" options={{ animation: 'fade_from_bottom' }} />
              <Stack.Screen name="stats" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="smart-builder" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="ai-assistant" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="tag-cleaner" options={{ animation: 'slide_from_right' }} />
            </Stack>
            <MorphingPlayerHost />
            <PlaybackErrorSnackbar />
            <StartupRevealOverlay visible={showSplashAnim} onDone={() => setShowSplashAnim(false)} />
          </View>
        </PaperProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
