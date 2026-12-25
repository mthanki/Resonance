import type { EnhancementConfig, EnhancementPreset } from '../../modules/resonance-audio';

// Exact 20 center frequencies from Lenovo 81VW Dolby DAX3 tuning XML (fs=48000 Hz)
export const BAND_20_FREQS = [
  47, 141, 234, 328, 469, 656, 844, 1031, 1313, 1688,
  2250, 3000, 3750, 4688, 5813, 7125, 9000, 11250, 13875, 19688,
] as const;

export const BAND_10_LABELS = [
  '31', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k',
] as const;

const LENOVO_81VW_L_Q4 = [
  0, 137, 144, 115, 65, -12, -104, -72, 4, 41,
  14, 41, -6, 36, -20, 32, 39, 60, 92, 32,
];
const LENOVO_81VW_R_Q4 = [
  0, 137, 144, 115, -3, -18, -51, -14, 36, 68,
  30, 41, -36, 16, -33, 12, 43, 83, 102, 32,
];
const IEQ_BALANCED_Q4 = [
  157, 167, 218, 218, 203, 188, 192, 192, 205, 213,
  218, 209, 193, 159, 134, 97, 71, 22, -90, -283,
];
const IEQ_DETAILED_Q4 = [
  150, 142, 188, 216, 189, 195, 202, 199, 210, 225,
  230, 236, 235, 235, 214, 165, 112, 49, -24, -217,
];
const IEQ_WARM_Q4 = [
  114, 146, 183, 169, 170, 128, 103, 90, 98, 126,
  127, 140, 96, 85, 80, 66, 38, -32, -132, -275,
];

const BAND_10_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function normalizeIeq(rawQ4: number[], refMeanDb: number, scale: number, maxDb: number): number[] {
  return rawQ4.map((v) => clamp((v / 16 - refMeanDb) * scale, -maxDb, maxDb));
}

export function getPresetCurve20Db(preset: EnhancementPreset, customBands10?: number[]): number[] {
  switch (preset) {
    case 'lenovo_81vw':
      return LENOVO_81VW_L_Q4.map((l, i) => clamp(((l + LENOVO_81VW_R_Q4[i]) * 0.5) / 16, -6, 6));
    case 'headphone_balanced':
      return [
        1.8, 1.4, 0.5, -0.8, -0.8, -0.3, 0.0, 0.0, 0.2, 0.6,
        1.0, 1.2, 1.0, 0.8, 0.9, 1.2, 1.6, 1.8, 1.3, 0.6,
      ];
    case 'dynamic_surround':
      return [
        2.2, 1.6, 0.6, -0.6, -0.6, -0.2, 0.2, 0.5, 1.0, 1.4,
        1.8, 1.8, 1.4, 1.0, 1.0, 1.3, 1.8, 1.8, 1.2, 0.5,
      ];
    case 'warm':
      return [
        2.4, 2.0, 1.2, 0.4, 0.0, -0.3, -0.4, -0.4, -0.2, 0.0,
        0.2, 0.2, 0.0, -0.3, -0.5, -0.6, -0.6, -0.8, -1.0, -1.2,
      ];
    case 'detailed':
      return [
        0.8, 0.4, -0.2, -0.8, -0.8, -0.4, 0.0, 0.2, 0.6, 1.0,
        1.5, 1.8, 1.8, 1.6, 1.8, 2.2, 2.4, 2.0, 1.4, 0.6,
      ];
    case 'custom': {
      const bands = customBands10 && customBands10.length === 10 ? customBands10 : new Array(10).fill(0);
      return BAND_20_FREQS.map((f) => {
        const logF = Math.log(f);
        if (f <= BAND_10_FREQS[0]) return clamp(bands[0], -12, 12);
        if (f >= BAND_10_FREQS[9]) return clamp(bands[9], -12, 12);
        let idx = 0;
        while (idx < 8 && BAND_10_FREQS[idx + 1] < f) idx++;
        const t = clamp(
          (logF - Math.log(BAND_10_FREQS[idx])) /
            (Math.log(BAND_10_FREQS[idx + 1]) - Math.log(BAND_10_FREQS[idx])),
          0,
          1
        );
        return clamp(bands[idx] * (1 - t) + bands[idx + 1] * t, -12, 12);
      });
    }
  }
}

export interface PresetMeta {
  id: EnhancementPreset;
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
}

export const ENHANCEMENT_PRESETS: PresetMeta[] = [
  {
    id: 'headphone_balanced',
    label: 'Headphone Balanced',
    shortLabel: 'Balanced',
    description: 'Dolby Headphone IEQ target — warm low end, crisp vocals, smooth highs.',
    icon: 'headphones',
  },
  {
    id: 'lenovo_81vw',
    label: 'Lenovo 81VW Curve',
    shortLabel: 'Laptop',
    description: 'Exact 20-band VLLDP curve captured from your Lenovo laptop speakers.',
    icon: 'laptop',
  },
  {
    id: 'dynamic_surround',
    label: 'Dynamic / Surround',
    shortLabel: 'Dynamic',
    description: 'Wider stereo stage, vocal lift, and stronger Volume Leveler.',
    icon: 'surround-sound',
  },
  {
    id: 'warm',
    label: 'Warm',
    shortLabel: 'Warm',
    description: 'Richer bass body and relaxed upper treble for long earphone sessions.',
    icon: 'waves',
  },
  {
    id: 'detailed',
    label: 'Detailed',
    shortLabel: 'Detailed',
    description: 'Airy clarity and crisp separation inspired by Dolby IEQ Detailed.',
    icon: 'auto-fix',
  },
  {
    id: 'custom',
    label: 'Custom EQ',
    shortLabel: 'Custom',
    description: 'Your own 10-band curve layered with the leveler & peak limiter.',
    icon: 'tune-vertical',
  },
];

export const DEFAULT_ENHANCEMENT_CONFIG: EnhancementConfig = {
  enabled: false,
  preset: 'headphone_balanced',
  intensity: 0.65,
  volumeLeveler: false,
  surroundEnabled: false,
  surroundStrength: 0.35,
  bassBoostEnabled: false,
  bassBoostStrength: 0.25,
  customBands10: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  autoSwitchOutput: true,
};
