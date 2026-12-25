import React from 'react';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

interface Props {
  size?: number;
  rounded?: boolean;
}

const STARS = [
  [12, 14, 0.8], [26, 9, 0.6], [42, 18, 0.9], [64, 12, 0.7], [83, 19, 0.8],
  [18, 52, 0.7], [31, 61, 0.5], [53, 47, 0.6], [14, 78, 0.8], [27, 84, 0.5],
  [74, 44, 0.7], [88, 56, 0.6], [48, 26, 0.5], [91, 10, 0.7], [6, 39, 0.5],
] as const;

/**
 * Resonance logo echoing the uploaded 2007 Metro Station self-titled cover:
 * cosmic starry black background + horizontal glowing light-streak waveform +
 * bold geometric lettermark with smooth horizontal blue/cyan fade.
 */
export function ResonanceLogo({ size = 40, rounded = true }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="streakGlow" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#1E64D8" stopOpacity="0.35" />
          <Stop offset="0.32" stopColor="#4C9BFF" stopOpacity="0.95" />
          <Stop offset="0.58" stopColor="#FFFFFF" stopOpacity="1" />
          <Stop offset="0.82" stopColor="#5CE1E6" stopOpacity="0.95" />
          <Stop offset="1" stopColor="#0A3570" stopOpacity="0.35" />
        </LinearGradient>
        <LinearGradient id="streakSub" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#0A3570" stopOpacity="0.2" />
          <Stop offset="0.45" stopColor="#5CE1E6" stopOpacity="0.8" />
          <Stop offset="0.78" stopColor="#4C9BFF" stopOpacity="0.75" />
          <Stop offset="1" stopColor="#000000" stopOpacity="0" />
        </LinearGradient>
        <LinearGradient id="letterFade" x1="0" y1="0" x2="1" y2="0.2">
          <Stop offset="0" stopColor="#6CE5FF" />
          <Stop offset="0.45" stopColor="#4C9BFF" />
          <Stop offset="0.82" stopColor="#2979FF" />
          <Stop offset="1" stopColor="#163F9E" />
        </LinearGradient>
      </Defs>

      <Rect width="100" height="100" rx={rounded ? 22 : 0} fill="#020307" />

      {STARS.map(([cx, cy, r], i) => (
        <Circle key={i} cx={cx} cy={cy} r={r} fill="#DCEBFF" opacity={0.55 + (i % 3) * 0.15} />
      ))}

      {/* Upper horizontal light-streak trails */}
      <Path d="M0 30 Q26 27, 48 31 T100 29" stroke="#1E64D8" strokeWidth="4.2" strokeOpacity="0.32" fill="none" />
      <Path d="M0 32 Q30 35, 56 29 T100 33" stroke="url(#streakSub)" strokeWidth="2.1" fill="none" />
      <Path d="M0 30.5 Q22 29.5, 44 30.5 T100 30" stroke="url(#streakGlow)" strokeWidth="1.6" fill="none" />
      <Path d="M0 34 Q38 30, 62 34 T100 31.5" stroke="#5CE1E6" strokeWidth="0.9" strokeOpacity="0.75" fill="none" />
      <Path d="M0 28 Q20 30, 52 28 T100 28.5" stroke="#FFFFFF" strokeWidth="0.7" strokeOpacity="0.65" fill="none" />

      {/* Bold geometric corner wordmark emblem with horizontal fade */}
      <SvgText
        x="86"
        y="83"
        textAnchor="end"
        fill="url(#letterFade)"
        fontSize="44"
        fontWeight="900"
        letterSpacing="-2">
        R
      </SvgText>
      <Rect x="16" y="75" width="34" height="3.5" rx="1.75" fill="url(#letterFade)" opacity="0.9" />
      <Rect x="24" y="81" width="26" height="2.4" rx="1.2" fill="url(#streakSub)" opacity="0.75" />
    </Svg>
  );
}
