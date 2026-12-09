/**
 * The skeletons' voices: our own shouts, made by a small formant synthesiser (a
 * buzzing glottal source through moving mouth resonances). No recordings.
 */
import { seededRandom } from './mixer'

export const GRITO_RATE = 22050

export const GRITOS = ['hey', 'ole', 'orale', 'ajua', 'ayayay', 'ay', 'laugh'] as const
export type Grito = (typeof GRITOS)[number]

/** One point of a mouth movement; values glide from each point to the next. */
interface Key {
  /** Seconds. */
  t: number
  /** Pitch of the vocal folds. */
  f0: number
  /** First three mouth resonances. */
  f: Vowel
  /** Voiced loudness, 0 to 1. */
  v: number
  /** Breath through the same mouth shape, 0 to 1. */
  h?: number
}

type Vowel = readonly [number, number, number]

const A: Vowel = [760, 1250, 2550]
const E: Vowel = [500, 1850, 2600]
const I: Vowel = [320, 2250, 3000]
const O: Vowel = [520, 920, 2450]
const U: Vowel = [340, 760, 2350]
const L: Vowel = [380, 1350, 2700]
/** The tongue tap of a Spanish r. */
const R: Vowel = [420, 1500, 1950]

interface Singer {
  /** Pitch multiplier. */
  pitch: number
  /** Mouth size: above 1 is smaller, as in a higher voice. */
  tract: number
  delay: number
  gain: number
}

/** The band shouts together: a lead with two others slightly off. */
const CREW: readonly Singer[] = [
  { pitch: 1, tract: 1, delay: 0, gain: 1 },
  { pitch: 0.79, tract: 0.93, delay: 0.026, gain: 0.5 },
  { pitch: 1.19, tract: 1.07, delay: 0.043, gain: 0.35 },
]
const LADY: readonly Singer[] = [{ pitch: 1, tract: 1.17, delay: 0, gain: 1 }]

/** "ha": a puff of breath into a short, falling vowel. */
function ha(at: number, f0: number, length: number): Key[] {
  return [
    { t: at, f0, f: A, v: 0, h: 0 },
    { t: at + 0.025, f0, f: A, v: 0.05, h: 0.8 },
    { t: at + 0.055, f0: f0 * 1.06, f: A, v: 1, h: 0.15 },
    { t: at + length * 0.75, f0: f0 * 0.9, f: A, v: 0.55, h: 0.12 },
    { t: at + length, f0: f0 * 0.82, f: A, v: 0, h: 0 },
  ]
}

/** "ay": an open vowel closing to i. */
function ay(at: number, f0: number, length: number, rise: number, fall: number): Key[] {
  return [
    { t: at, f0: f0 * 0.82, f: A, v: 0, h: 0 },
    { t: at + 0.04, f0, f: A, v: 1, h: 0.08 },
    { t: at + length * 0.55, f0: f0 * rise, f: A, v: 1, h: 0.06 },
    { t: at + length * 0.82, f0: f0 * (rise + fall) * 0.5, f: I, v: 0.75 },
    { t: at + length, f0: f0 * fall, f: I, v: 0 },
  ]
}

const SCRIPTS: Record<Grito, { keys: Key[]; crew: readonly Singer[]; vibrato: number }> = {
  hey: {
    crew: CREW,
    vibrato: 0,
    keys: [
      { t: 0, f0: 210, f: E, v: 0, h: 0 },
      { t: 0.045, f0: 220, f: E, v: 0.05, h: 0.9 },
      { t: 0.085, f0: 262, f: E, v: 1, h: 0.1 },
      { t: 0.2, f0: 247, f: E, v: 0.85 },
      { t: 0.32, f0: 196, f: I, v: 0 },
    ],
  },
  ole: {
    crew: CREW,
    vibrato: 0.012,
    keys: [
      { t: 0, f0: 196, f: O, v: 0 },
      { t: 0.045, f0: 208, f: O, v: 0.8 },
      { t: 0.19, f0: 220, f: O, v: 0.75 },
      { t: 0.235, f0: 250, f: L, v: 0.35 },
      { t: 0.3, f0: 311, f: E, v: 1 },
      { t: 0.55, f0: 330, f: E, v: 0.9 },
      { t: 0.74, f0: 270, f: E, v: 0 },
    ],
  },
  orale: {
    crew: CREW,
    vibrato: 0.01,
    keys: [
      { t: 0, f0: 250, f: O, v: 0 },
      { t: 0.04, f0: 294, f: O, v: 1, h: 0.06 },
      { t: 0.19, f0: 302, f: O, v: 0.9 },
      { t: 0.215, f0: 285, f: R, v: 0.12 },
      { t: 0.25, f0: 278, f: A, v: 0.85 },
      { t: 0.38, f0: 262, f: A, v: 0.75 },
      { t: 0.43, f0: 250, f: L, v: 0.35 },
      { t: 0.5, f0: 247, f: E, v: 0.85 },
      { t: 0.74, f0: 185, f: E, v: 0 },
    ],
  },
  ajua: {
    crew: CREW,
    vibrato: 0.035,
    keys: [
      { t: 0, f0: 220, f: A, v: 0 },
      { t: 0.045, f0: 233, f: A, v: 0.8 },
      { t: 0.16, f0: 247, f: A, v: 0.6 },
      { t: 0.2, f0: 250, f: U, v: 0, h: 0.5 },
      { t: 0.27, f0: 262, f: U, v: 0.05, h: 1 },
      { t: 0.32, f0: 294, f: U, v: 0.85, h: 0.1 },
      { t: 0.52, f0: 440, f: U, v: 0.95 },
      { t: 0.66, f0: 466, f: A, v: 1, h: 0.05 },
      { t: 1.15, f0: 440, f: A, v: 0.9 },
      { t: 1.45, f0: 262, f: A, v: 0 },
    ],
  },
  ayayay: {
    crew: CREW,
    vibrato: 0.04,
    keys: [...ay(0, 330, 0.3, 1.12, 0.94), ...ay(0.33, 392, 0.3, 1.12, 0.94), ...ay(0.68, 440, 1.05, 1.1, 0.62)],
  },
  ay: { crew: LADY, vibrato: 0.045, keys: ay(0, 523, 0.7, 1.32, 0.88) },
  laugh: {
    crew: CREW,
    vibrato: 0,
    keys: [...ha(0, 330, 0.16), ...ha(0.18, 311, 0.15), ...ha(0.35, 277, 0.15), ...ha(0.52, 247, 0.16), ...ha(0.7, 220, 0.3)],
  },
}

/** Coefficients of one two-pole resonance with unit gain at 0 Hz. */
function resonance(frequency: number, bandwidth: number): [number, number, number] {
  const radius = Math.exp((-Math.PI * bandwidth) / GRITO_RATE)
  const c = -radius * radius
  const b = 2 * radius * Math.cos((2 * Math.PI * frequency) / GRITO_RATE)
  return [1 - b - c, b, c]
}

const BANDWIDTHS = [90, 110, 160, 260]
const FOURTH = 3500
/** Samples between mouth-shape updates (under 2 ms). */
const BLOCK = 32

function sing(out: Float32Array, keys: readonly Key[], singer: Singer, vibrato: number, seed: number) {
  const random = seededRandom(seed)
  const state = BANDWIDTHS.map(() => [0, 0] as [number, number])
  let filters: [number, number, number][] = []
  let key = 0
  let phase = 0
  let wobble = 1
  let flow = 0
  let f0 = keys[0]!.f0
  let voiced = 0
  let breath = 0
  const first = Math.floor(singer.delay * GRITO_RATE)
  const length = Math.floor(keys[keys.length - 1]!.t * GRITO_RATE)
  for (let i = 0; i < length && first + i < out.length; i++) {
    const t = i / GRITO_RATE
    if (i % BLOCK === 0) {
      while (key < keys.length - 2 && keys[key + 1]!.t <= t) key += 1
      const from = keys[key]!
      const to = keys[key + 1]!
      const raw = Math.min(1, Math.max(0, (t - from.t) / Math.max(0.001, to.t - from.t)))
      const mix = raw * raw * (3 - 2 * raw)
      const lerp = (a: number, b: number) => a + (b - a) * mix
      f0 = lerp(from.f0, to.f0)
      voiced = lerp(from.v, to.v)
      breath = lerp(from.h ?? 0, to.h ?? 0)
      const formants = [lerp(from.f[0], to.f[0]), lerp(from.f[1], to.f[1]), lerp(from.f[2], to.f[2]), FOURTH]
      filters = formants.map((f, n) => resonance(f * singer.tract, BANDWIDTHS[n]!))
    }
    // Vibrato blooms after the attack, as on a held shout.
    const swing = 1 + vibrato * Math.min(1, t * 2.5) * Math.sin(2 * Math.PI * 6.2 * t + seed)
    phase += (f0 * singer.pitch * swing * wobble) / GRITO_RATE
    if (phase >= 1) {
      phase -= 1
      // No two cycles of a real voice are quite the same length.
      wobble = 1 + (random() - 0.5) * 0.024
    }
    // Glottal flow: opens slowly, shuts fast; its slope is what the mouth hears.
    const next = phase < 0.4 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.4) : phase < 0.56 ? Math.cos((Math.PI * (phase - 0.4)) / 0.32) : 0
    const pulse = ((next - flow) * GRITO_RATE) / (f0 * singer.pitch * 8)
    flow = next
    let sample = pulse * voiced + (random() * 2 - 1) * (breath * 0.22 + voiced * 0.012)
    for (let n = 0; n < filters.length; n++) {
      const [a, b, c] = filters[n]!
      const memory = state[n]!
      const y = a * sample + b * memory[0] + c * memory[1]
      memory[1] = memory[0]
      memory[0] = y
      sample = y
    }
    out[first + i] += sample * singer.gain
  }
}

const rendered = new Map<Grito, Float32Array>()

/** Mono samples at `GRITO_RATE`, peaking at 0.8; rendered once. */
export function gritoSamples(name: Grito): Float32Array {
  const cached = rendered.get(name)
  if (cached) return cached
  const { keys, crew, vibrato } = SCRIPTS[name]
  const seconds = keys[keys.length - 1]!.t + Math.max(...crew.map((singer) => singer.delay))
  const out = new Float32Array(Math.ceil(seconds * GRITO_RATE) + 32)
  crew.forEach((singer, index) => sing(out, keys, singer, vibrato, 0x5ca1 + GRITOS.indexOf(name) * 16 + index))
  // Take out the rumble, then shout at an even level.
  let last = 0
  let high = 0
  let peak = 0
  const pole = Math.exp((-2 * Math.PI * 110) / GRITO_RATE)
  for (let i = 0; i < out.length; i++) {
    const x = out[i]!
    high = pole * (high + x - last)
    last = x
    out[i] = high
    peak = Math.max(peak, Math.abs(high))
  }
  const fade = Math.floor(GRITO_RATE * 0.008)
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fade, (out.length - 1 - i) / fade)
    out[i] = (out[i]! / (peak || 1)) * 0.8 * edge
  }
  rendered.set(name, out)
  return out
}
