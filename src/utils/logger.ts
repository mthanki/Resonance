import { ResonanceAudio } from '../../modules/resonance-audio';

export const appLog = {
  info(component: string, message: string) {
    console.log(`[Resonance:${component}] ${message}`);
    try {
      ResonanceAudio.logFromJs('i', component, message);
    } catch {
      // ignore if native logger unavailable
    }
  },
  warn(component: string, message: string, error?: unknown) {
    const extra = error instanceof Error ? ` (${error.message})` : error ? ` (${String(error)})` : '';
    console.warn(`[Resonance:${component}] ${message}${extra}`);
    try {
      ResonanceAudio.logFromJs('w', component, `${message}${extra}`);
    } catch {
      // ignore
    }
  },
  error(component: string, message: string, error?: unknown) {
    const extra =
      error instanceof Error
        ? `\n${error.stack ?? error.message}`
        : error
        ? ` (${String(error)})`
        : '';
    console.error(`[Resonance:${component}] ${message}${extra}`);
    try {
      ResonanceAudio.logFromJs('e', component, `${message}${extra}`);
    } catch {
      // ignore
    }
  },
};
