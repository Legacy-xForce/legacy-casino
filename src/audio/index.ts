/**
 * Sound interface used by scenes and HUD. Everything is synthesized with Web
 * Audio at play time; there are no sample files.
 */
import { browserEnvironment, createSfx } from './engine'

export type SfxName =
  | 'ui-tap'
  | 'chip-place'
  | 'chip-stack'
  | 'chip-collect'
  | 'card-deal'
  | 'card-flip'
  | 'card-slide'
  | 'check-knock'
  | 'turn-alert'
  | 'slot-button'
  | 'slot-spin'
  | 'slot-reel-stop'
  | 'slot-anticipation'
  | 'slot-scatter'
  | 'bonus-buy'
  | 'skull-chorus'
  | 'skull-burst'
  | 'voice-hey'
  | 'voice-ole'
  | 'voice-orale'
  | 'voice-ajua'
  | 'voice-ayayay'
  | 'voice-ay'
  | 'voice-laugh'
  | 'fiesta-loop'
  | 'coin'
  | 'win-small'
  | 'win-big'
  | 'win-huge'
  | 'lose'
  | 'wheel-tick'
  | 'wheel-spin'
  | 'topslot-stop'
  | 'bonus-intro'
  | 'coin-flip'
  | 'peg-hit'
  | 'tile-flip'
  | 'tile-drop'
  | 'wild-boom'
  | 'multiplier-up'
  | 'free-spins'

export interface SfxOptions {
  volume?: number
  /** Playback rate / pitch multiplier. */
  rate?: number
  /** -1 (left) to 1 (right). */
  pan?: number
}

export interface Sfx {
  /** Returns a stop function (meaningful for long sounds such as spins). */
  play(name: SfxName, options?: SfxOptions): () => void
  /** Call from a user gesture before the first sound can play. */
  unlock(): void
  setMuted(muted: boolean): void
  readonly muted: boolean
  /** Silences the music only; effects and voices still play. */
  setMusicMuted(muted: boolean): void
  readonly musicMuted: boolean
}

const engine = createSfx(browserEnvironment())

export const sfx: Sfx = engine

// A replaced module must not leave loops playing.
import.meta.hot?.dispose(() => engine.dispose())
