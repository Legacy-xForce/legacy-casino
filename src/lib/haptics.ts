import type { SfxName } from '@/audio'

/** Vibration patterns (ms) for your own actions and results. Sounds not listed stay still. */
const PATTERNS: Partial<Record<SfxName, number[]>> = {
  'chip-place': [10],
  'chip-collect': [10],
  'win-small': [25],
  'win-big': [35, 40, 35],
  'win-huge': [45, 40, 45, 40, 70],
}

/**
 * Haptic tick for a HUD sound, only where the device supports it and the player
 * has not asked for reduced motion.
 */
export function haptic(name: SfxName, target: Navigator | undefined = globalThis.navigator): void {
  const pattern = PATTERNS[name]
  if (!pattern || typeof target?.vibrate !== 'function') return
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  try {
    target.vibrate(pattern)
  } catch {
    /* blocked before the first gesture: nothing to do */
  }
}
