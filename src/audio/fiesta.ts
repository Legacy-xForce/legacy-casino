/**
 * "La Banda de Huesos": an original sixteen-bar ranchera for the skeleton band,
 * written for this project and rendered sample by sample, so it loops without a
 * seam. Guitarrón on the beat, vihuela on the off-beat, two trumpets in thirds
 * and a shaker. Notes that ring past the last bar wrap around to the first.
 */

export const FIESTA_BPM = 116
/** Two beats to the bar, two eighths to the beat. */
export const FIESTA_BARS = 16
const EIGHTH = 60 / FIESTA_BPM / 2
export const FIESTA_SECONDS = FIESTA_BARS * 4 * EIGHTH

type Chord = 'G' | 'C' | 'D7'

const CHORDS: readonly Chord[] = ['G', 'G', 'D7', 'D7', 'D7', 'D7', 'G', 'G', 'C', 'C', 'G', 'G', 'D7', 'D7', 'G', 'G']

/** MIDI notes: the bass walks root then fifth; the strum is a close voicing. */
const HARMONY: Record<Chord, { bass: readonly [number, number]; strum: readonly number[] }> = {
  G: { bass: [43, 38], strum: [67, 71, 74, 79] },
  C: { bass: [36, 43], strum: [67, 72, 76, 79] },
  D7: { bass: [38, 45], strum: [66, 69, 72, 74] },
}

/** Lead trumpet, one bar per string of eighths: a note, `-` to hold, `.` to rest. */
const MELODY = [
  'D5 B4 D5 G5',
  'B5 - A5 G5',
  'F#5 - A5 -',
  'C5 - . D5',
  'E5 F#5 G5 A5',
  'C6 - B5 A5',
  'B5 G5 D5 -',
  '. D5 G5 A5',
  'G5 - E5 G5',
  'C6 - - B5',
  'B5 A5 G5 -',
  'D5 - . B4',
  'C5 E5 A5 -',
  'F#5 E5 F#5 A5',
  'G5 - B5 -',
  'G5 . D5 .',
]

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** G major, as pitch classes: the second trumpet stays a third below inside it. */
const SCALE = [7, 9, 11, 0, 2, 4, 6]

export function midiOf(name: string): number {
  const match = /^([A-G])(#?)(\d)$/.exec(name)
  if (!match) throw new Error(`not a note: ${name}`)
  return (Number(match[3]) + 1) * 12 + STEPS[match[1]!]! + (match[2] ? 1 : 0)
}

/** The note two scale steps down (G major). */
export function thirdBelow(midi: number): number {
  let note = midi
  for (let steps = 0; steps < 2;) {
    note -= 1
    if (SCALE.includes(note % 12)) steps += 1
  }
  return note
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export interface Note {
  midi: number
  /** Position and length in eighths. */
  at: number
  length: number
}

export function melodyNotes(): Note[] {
  const notes: Note[] = []
  let held: Note | null = null
  MELODY.forEach((bar, b) => {
    bar.split(' ').forEach((token, i) => {
      if (token === '-') {
        if (held) held.length += 1
        return
      }
      held = token === '.' ? null : { midi: midiOf(token), at: b * 4 + i, length: 1 }
      if (held) notes.push(held)
    })
  })
  return notes
}

// ---------------------------------------------------------------------------
// Instruments

/** One cycle of a harmonic series, for the brass. */
function wavetable(harmonics: readonly number[], size = 2048): Float32Array {
  const table = new Float32Array(size)
  harmonics.forEach((level, h) => {
    for (let i = 0; i < size; i += 1) table[i]! += level * Math.sin((2 * Math.PI * (h + 1) * i) / size)
  })
  return table
}

/** The rate the loop is played from; the audio context resamples it. */
export const FIESTA_RATE = 32000
let rendered: Float32Array | undefined

/** The loop, rendered once. Call ahead of the first spin so that spin does not stall. */
export function fiestaSamples(): Float32Array {
  return (rendered ??= renderFiesta(FIESTA_RATE))
}

export function renderFiesta(sampleRate: number): Float32Array {
  const length = Math.round(FIESTA_SECONDS * sampleRate)
  const out = new Float32Array(length)
  let seed = 0x51ee1
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 0x80000000 - 1
  }
  const mix = (index: number, value: number) => {
    out[index % length]! += value
  }
  const sample = (seconds: number) => Math.round(seconds * sampleRate)

  /** Plucked string (Karplus–Strong): a noise burst circulating in a damped delay line. */
  function pluck(midi: number, at: number, seconds: number, gain: number) {
    const period = Math.max(2, Math.round(sampleRate / hz(midi)))
    const line = new Float32Array(period)
    let last = 0
    for (let i = 0; i < period; i += 1) {
      last += 0.6 * (noise() - last)
      line[i] = last
    }
    const start = sample(at)
    const total = sample(seconds)
    for (let i = 0; i < total; i += 1) {
      const k = i % period
      const value = line[k]!
      line[k] = (value + line[(k + 1) % period]!) * 0.4975
      mix(start + i, value * gain * Math.min(1, (total - i) / (total * 0.3)))
    }
  }

  /** Guitarrón: a fat fundamental with its octave, thumbed hard. */
  function bass(midi: number, at: number, gain: number) {
    const f = hz(midi)
    const start = sample(at)
    const total = sample(0.46)
    for (let i = 0; i < total; i += 1) {
      const t = i / sampleRate
      const envelope = Math.min(1, t / 0.006) * Math.exp(-t * 8.5) * Math.min(1, (total - i) / (total * 0.2))
      const w = 2 * Math.PI * f * t
      mix(
        start + i,
        gain * envelope * (Math.sin(w) + 0.55 * Math.sin(2 * w) * Math.exp(-t * 6) + 0.18 * Math.sin(3 * w) * Math.exp(-t * 14)),
      )
    }
    pluck(midi + 12, at, 0.2, gain * 0.28)
  }

  const bright = wavetable([1, 0.72, 0.58, 0.42, 0.3, 0.2, 0.13, 0.08])
  const mellow = wavetable([1, 0.42, 0.2, 0.09, 0.03])

  /** Mariachi trumpet: a scoop up to pitch, a bright attack, then vibrato. */
  function trumpet(midi: number, at: number, seconds: number, gain: number) {
    const f = hz(midi)
    const start = sample(at)
    const total = sample(seconds)
    const size = bright.length
    let phase = 0
    for (let i = 0; i < total; i += 1) {
      const t = i / sampleRate
      const scoop = 1 - 0.035 * Math.exp(-t * 60)
      const vibrato = t > 0.16 ? Math.sin(2 * Math.PI * 5.6 * t) * 0.006 * Math.min(1, (t - 0.16) / 0.2) : 0
      phase = (phase + (f * scoop * (1 + vibrato) * size) / sampleRate) % size
      const k = Math.floor(phase)
      const next = (k + 1) % size
      const frac = phase - k
      const high = bright[k]! + (bright[next]! - bright[k]!) * frac
      const low = mellow[k]! + (mellow[next]! - mellow[k]!) * frac
      const blare = Math.exp(-t * 7) * 0.75 + 0.25
      const envelope = Math.min(1, t / 0.022) * Math.min(1, (seconds - t) / 0.05) * (0.82 + 0.18 * Math.exp(-t * 5))
      mix(start + i, gain * Math.max(0, envelope) * (high * blare + low * (1 - blare)))
    }
  }

  function shaker(at: number, gain: number) {
    const start = sample(at)
    const total = sample(0.07)
    let previous = 0
    for (let i = 0; i < total; i += 1) {
      const t = i / sampleRate
      const value = noise()
      // The difference of neighbours is a cheap high-pass.
      mix(start + i, gain * (value - previous) * Math.min(1, t / 0.012) * Math.exp(-t * 55))
      previous = value
    }
  }

  CHORDS.forEach((chord, bar) => {
    const { bass: roots, strum } = HARMONY[chord]
    for (let beat = 0; beat < 2; beat += 1) {
      const on = (bar * 4 + beat * 2) * EIGHTH
      const off = on + EIGHTH
      bass(roots[beat]!, on, 0.34)
      strum.forEach((midi, i) => pluck(midi, off + i * 0.007, 0.2, 0.17))
      shaker(on, 0.05)
      shaker(off, 0.11)
    }
  })
  for (const note of melodyNotes()) {
    const at = note.at * EIGHTH
    const seconds = note.length * EIGHTH * 0.94
    trumpet(note.midi, at, seconds, 0.13)
    trumpet(thirdBelow(note.midi), at + 0.008, seconds - 0.008, 0.085)
  }

  let peak = 0
  for (const value of out) peak = Math.max(peak, Math.abs(value))
  const scale = peak > 0 ? 0.85 / peak : 0
  for (let i = 0; i < length; i += 1) out[i]! *= scale
  return out
}
