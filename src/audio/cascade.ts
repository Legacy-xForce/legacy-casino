import type { SfxName } from './index'

/** Semitones above the first hit for each cascade of a spin: up a major scale. */
const STEPS = [0, 2, 4, 5, 7, 9, 11, 12]

/** Playback rate for a cascade's hit, so a chain of wins climbs in pitch. */
export function cascadeRate(step: number): number {
  return 2 ** (STEPS[Math.max(0, Math.min(step, STEPS.length - 1))]! / 12)
}

/** What the band shouts on each cascade: bigger the longer the chain runs. */
const SHOUTS: readonly SfxName[] = ['voice-hey', 'voice-ole', 'voice-orale', 'voice-ajua']

export function cascadeShout(step: number): SfxName {
  return SHOUTS[Math.max(0, Math.min(step, SHOUTS.length - 1))]!
}
