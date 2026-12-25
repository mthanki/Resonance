import { MD3DarkTheme, type MD3Theme } from 'react-native-paper';

/**
 * Resonance Material Design 3 palette — YouTube Music–inspired Pitch Black + Red + White.
 * Now Playing dynamically adapts from real album art pixels; everywhere else is Red/White/Black.
 */
export const Colors = {
  background: '#000000',
  surfaceLowest: '#000000',
  surfaceLow: '#0F0F0F',
  surface: '#161616',
  surfaceHigh: '#212121',
  surfaceHighest: '#2E2E2E',

  primary: '#FF0033',
  primaryBright: '#FF4D6D',
  primaryDeep: '#CC0029',
  onPrimary: '#FFFFFF',
  primaryContainer: '#3D0A14',
  onPrimaryContainer: '#FFD6DC',

  secondary: '#FFFFFF',
  onSecondary: '#0F0F0F',
  secondaryContainer: '#262626',
  onSecondaryContainer: '#F5F5F5',

  tertiary: '#FF6B81',
  onTertiary: '#2A0007',

  text: '#FFFFFF',
  textMuted: '#AAAAAA',
  textSubtle: '#717171',
  outline: '#303030',
  outlineVariant: '#202020',

  error: '#FF4E45',
  errorContainer: '#4C0D0A',
  onErrorContainer: '#FFDAD6',

  success: '#2BA640',
  gradientTop: '#000000',
  gradientMid: '#000000',
  gradientBottom: '#000000',
} as const;

export const resonancePaperTheme: MD3Theme = {
  ...MD3DarkTheme,
  dark: true,
  roundness: 4,
  colors: {
    ...MD3DarkTheme.colors,
    primary: Colors.primary,
    onPrimary: Colors.onPrimary,
    primaryContainer: Colors.primaryContainer,
    onPrimaryContainer: Colors.onPrimaryContainer,
    secondary: Colors.secondary,
    onSecondary: Colors.onSecondary,
    secondaryContainer: Colors.secondaryContainer,
    onSecondaryContainer: Colors.onSecondaryContainer,
    tertiary: Colors.tertiary,
    onTertiary: Colors.onTertiary,
    background: Colors.background,
    surface: Colors.surface,
    surfaceVariant: Colors.surfaceHigh,
    onBackground: Colors.text,
    onSurface: Colors.text,
    onSurfaceVariant: Colors.textMuted,
    outline: Colors.outline,
    outlineVariant: Colors.outlineVariant,
    error: Colors.error,
    errorContainer: Colors.errorContainer,
    onErrorContainer: Colors.onErrorContainer,
    elevation: {
      level0: Colors.background,
      level1: Colors.surfaceLow,
      level2: Colors.surface,
      level3: Colors.surfaceHigh,
      level4: Colors.surfaceHighest,
      level5: '#333333',
    },
  },
};
