import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs, useSegments } from 'expo-router';
import { TouchableRipple } from 'react-native-paper';
import Animated, { useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUiStore } from '@/store/useUiStore';

const TAB_META: Record<string, { icon: string; activeIcon: string }> = {
  index: { icon: 'home-variant-outline', activeIcon: 'home-variant' },
  library: { icon: 'music-box-multiple-outline', activeIcon: 'music-box-multiple' },
  playlists: { icon: 'playlist-music-outline', activeIcon: 'playlist-music' },
  search: { icon: 'magnify', activeIcon: 'text-box-search' },
  settings: { icon: 'cog-outline', activeIcon: 'cog' },
};

export const TAB_BAR_HEIGHT = 56;
export const TAB_BAR_BOTTOM_MARGIN = 0;

function AnimatedTabIcon({
  focused,
  icon,
  activeIcon,
}: {
  focused: boolean;
  icon: string;
  activeIcon: string;
}) {
  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: withSpring(focused ? 1.18 : 0.96, { damping: 16, stiffness: 260, mass: 0.7 }) },
    ],
    opacity: withTiming(focused ? 1 : 0.58, { duration: 150 }),
  }));

  return (
    <View style={styles.tabInner}>
      <Animated.View style={iconAnimStyle}>
        <MaterialCommunityIcons
          name={(focused ? activeIcon : icon) as keyof typeof MaterialCommunityIcons.glyphMap}
          size={26}
          color={focused ? '#FFFFFF' : '#9E9E9E'}
        />
      </Animated.View>
    </View>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const bottomPad = Math.max(insets.bottom, 10);
  const tabBarHidden = useUiStore((s) => s.tabBarHidden);
  const setTabBarHidden = useUiStore((s) => s.setTabBarHidden);
  const triggerSearchFocus = useUiStore((s) => s.triggerSearchFocus);

  const inLibraryTab = segments[0] === '(tabs)' && (segments[1] as string | undefined) === 'library';
  const effectivelyHidden = tabBarHidden && inLibraryTab;

  const totalBarH = TAB_BAR_HEIGHT + bottomPad;

  const barWrapStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: withTiming(effectivelyHidden ? totalBarH + 4 : 0, { duration: 220 }) }],
    opacity: withTiming(effectivelyHidden ? 0 : 1, { duration: 180 }),
  }));

  useEffect(() => {
    if (!inLibraryTab && tabBarHidden) {
      setTabBarHidden(false);
    }
  }, [inLibraryTab, tabBarHidden, setTabBarHidden]);

  useEffect(() => {
    return () => setTabBarHidden(false);
  }, [setTabBarHidden]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: '#000000' },
        animation: 'shift',
      }}
      screenListeners={{
        tabPress: () => setTabBarHidden(false),
      }}
      tabBar={({ state, emitter, navigateToTab }) => (
        <Animated.View
          pointerEvents={effectivelyHidden ? 'none' : 'auto'}
          style={[styles.outerWrap, { paddingBottom: bottomPad, height: totalBarH }, barWrapStyle]}>
          <View style={styles.bar}>
            {state.routes.map((route, index) => {
              const meta = TAB_META[route.name] ?? { icon: 'circle-outline', activeIcon: 'circle' };
              const focused = state.index === index;

              return (
                <TouchableRipple
                  key={route.key}
                  borderless
                  rippleColor="rgba(255, 255, 255, 0.16)"
                  onPress={() => {
                    const event = emitter.emit({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    });
                    if (!focused && !event.defaultPrevented) {
                      navigateToTab(route.key);
                    } else if (focused && route.name === 'search') {
                      triggerSearchFocus();
                    }
                  }}
                  style={styles.tabBtn}>
                  <AnimatedTabIcon focused={focused} icon={meta.icon} activeIcon={meta.activeIcon} />
                </TouchableRipple>
              );
            })}
          </View>
        </Animated.View>
      )}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="playlists" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#121212',
    zIndex: 20,
  },
  bar: {
    flexDirection: 'row',
    backgroundColor: '#121212',
    paddingTop: 4,
    paddingBottom: 4,
    paddingHorizontal: 6,
    height: TAB_BAR_HEIGHT,
  },
  tabBtn: {
    flex: 1,
    borderRadius: 16,
  },
  tabInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
