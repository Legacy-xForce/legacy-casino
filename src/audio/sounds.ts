/** Every sound, synthesized from noise, oscillators and the shared room. */
import { FIESTA_RATE, fiestaSamples } from './fiesta'
import { GRITO_RATE, gritoSamples, type Grito } from './gritos'
import type { SfxName } from './index'
import { RATCHET_HZ } from './mixer'
import type { Mode, VoiceBuilder } from './voice'

export interface SoundDef {
  /** Output level; sets the balance between sounds. */
  level: number
  /** Reverb send amount. */
  reverb: number
  /** Runs until stopped. */
  loop?: boolean
  /** Background music: has its own mute switch. */
  music?: boolean
  /** Simultaneous copies before the oldest is cut. */
  maxVoices: number
  /** Repeats closer together than this are dropped. */
  minGapMs: number
  /** Random pitch variation per play, as a fraction. */
  jitter?: number
  build(v: VoiceBuilder): void
}

// ---- materials --------------------------------------------------------------

/** Two clay chips meeting: a dry, quickly damped clack. */
function clay(v: VoiceBuilder, at: number, gain: number, pitch = 1) {
  v.noise({ at, attack: 0.0005, decay: 0.016, gain: 0.55 * gain, filter: 'bandpass', freq: 3600 * pitch, q: 1 })
  v.noise({ at, decay: 0.03, gain: 0.22 * gain, filter: 'lowpass', freq: 1100 * pitch })
  v.modes(
    at,
    [
      [1240, 0.2, 0.042],
      [2160, 0.34, 0.048],
      [3390, 0.19, 0.028],
      [5120, 0.07, 0.015],
    ],
    gain,
    pitch,
  )
}

const COIN_MODES: readonly Mode[] = [
  [2350, 0.24, 0.34],
  [2364, 0.13, 0.3],
  [3180, 0.18, 0.26],
  [4735, 0.12, 0.18],
  [6320, 0.06, 0.12],
]

/** A small metal disc ringing. The close pair of modes gives it shimmer. */
function metal(v: VoiceBuilder, at: number, gain: number, pitch = 1) {
  v.noise({ at, attack: 0.0004, decay: 0.008, gain: 0.25 * gain, filter: 'highpass', freq: 5500 })
  v.modes(at, COIN_MODES, gain, pitch)
}

/** Knuckle on a padded table. */
function knock(v: VoiceBuilder, at: number, gain: number) {
  v.noise({ at, decay: 0.025, gain: 0.6 * gain, filter: 'lowpass', freq: 1300 })
  v.tone({ at, freq: 125, to: 82, decay: 0.12, gain: 0.55 * gain })
  v.modes(
    at,
    [
      [178, 0.4, 0.11],
      [286, 0.26, 0.075],
      [455, 0.13, 0.05],
      [930, 0.05, 0.022],
    ],
    gain,
  )
}

/** Heavy mechanism coming to rest. */
function thunk(v: VoiceBuilder, at: number, gain: number) {
  v.tone({ at, freq: 155, to: 50, glide: 0.1, decay: 0.2, gain: 0.8 * gain })
  v.tone({ at, type: 'triangle', freq: 245, to: 112, glide: 0.05, decay: 0.09, gain: 0.3 * gain })
  v.noise({ at, decay: 0.065, gain: 0.7 * gain, filter: 'lowpass', freq: 720 })
  v.noise({ at, attack: 0.0005, decay: 0.014, gain: 0.32 * gain, filter: 'bandpass', freq: 2500, q: 1.1 })
  v.modes(
    at,
    [
      [405, 0.15, 0.09],
      [1135, 0.075, 0.055],
      [2260, 0.035, 0.035],
    ],
    gain,
  )
  // The latch settling.
  v.tone({ at: at + 0.058, freq: 118, to: 72, decay: 0.07, gain: 0.22 * gain })
  v.noise({ at: at + 0.058, decay: 0.022, gain: 0.18 * gain, filter: 'lowpass', freq: 950 })
}

// ---- instruments ------------------------------------------------------------

/** Warm mallet: strong fundamental, brief woody overtone, soft detuned body. */
function mallet(v: VoiceBuilder, at: number, freq: number, gain: number, decay: number) {
  v.tone({ at, freq, attack: 0.005, decay, gain })
  v.tone({ at, freq: freq * 2.001, attack: 0.004, decay: decay * 0.45, gain: gain * 0.2 })
  v.tone({ at, freq: freq * 3.98, attack: 0.002, decay: 0.08, gain: gain * 0.09 })
  v.tone({ at, freq, type: 'triangle', detune: 6, attack: 0.012, decay: decay * 0.8, gain: gain * 0.22 })
}

/** Chime with slightly stretched partials. */
function bell(v: VoiceBuilder, at: number, freq: number, gain: number, decay: number) {
  v.modes(
    at + 0.002,
    [
      [freq, 1, decay],
      [freq * 1.003, 0.35, decay * 0.85],
      [freq * 2.006, 0.26, decay * 0.55],
      [freq * 3.015, 0.1, decay * 0.32],
      [freq * 4.17, 0.05, 0.09],
    ],
    gain,
  )
}

interface PadShape {
  attack: number
  hold: number
  decay: number
  /** Peak brightness. */
  cutoff: number
}

/** Soft string-like chord: detuned saws through a filter that opens and closes. */
function pad(v: VoiceBuilder, at: number, chord: readonly number[], gain: number, shape: PadShape) {
  const filter = v.filter('lowpass', shape.cutoff * 0.35, 0.5, v.out)
  const begin = v.time(at)
  const peak = begin + v.span(shape.attack)
  const end = peak + v.span(shape.hold + shape.decay)
  filter.frequency.setValueAtTime(v.hz(shape.cutoff * 0.35), begin)
  filter.frequency.exponentialRampToValueAtTime(v.hz(shape.cutoff), peak)
  filter.frequency.exponentialRampToValueAtTime(v.hz(shape.cutoff * 0.4), end)
  for (const freq of chord) {
    for (const detune of [-8, 7]) {
      v.tone({ at, freq, detune, type: 'sawtooth', ...shape, gain, into: filter })
    }
  }
}

/** Airy high sparkle. */
function shimmer(v: VoiceBuilder, at: number, attack: number, decay: number, gain: number) {
  v.noise({ at, attack, decay, gain, filter: 'highpass', freq: 7200, source: 'rustle' })
}

function coinShower(v: VoiceBuilder, from: number, to: number, count: number, gain: number) {
  const step = (to - from) / count
  for (let i = 0; i < count; i++) {
    const fade = 1 - (i / count) * 0.55
    metal(v, from + i * step + v.between(0, step * 0.9), gain * fade * v.between(0.6, 1), v.between(0.92, 1.28))
  }
}

/** One flick of a maraca: seeds hitting the far side, then settling. */
function shaker(v: VoiceBuilder, at: number, gain: number) {
  v.noise({ at, attack: 0.012, decay: 0.05, gain: 0.5 * gain, filter: 'bandpass', freq: 6200, q: 1.1 })
  v.noise({ at: at + 0.008, attack: 0.01, decay: 0.07, gain: 0.45 * gain, filter: 'highpass', freq: 4800, source: 'rustle' })
}

/** Small hand drum: a skin with inharmonic overtones and a finger slap. */
function tambor(v: VoiceBuilder, at: number, freq: number, gain: number) {
  v.tone({ at, freq: freq * 1.28, to: freq, glide: 0.035, attack: 0.001, decay: 0.17, gain: 0.6 * gain })
  v.modes(
    at,
    [
      [freq * 1.59, 0.24, 0.085],
      [freq * 2.14, 0.13, 0.055],
      [freq * 2.65, 0.07, 0.035],
    ],
    gain,
  )
  v.noise({ at, attack: 0.0005, decay: 0.018, gain: 0.3 * gain, filter: 'bandpass', freq: 1800, q: 0.9 })
}

/**
 * Trumpet section: detuned saws that scoop up to pitch, through a filter that
 * blares open on the attack and mellows as the note is held.
 */
function brass(v: VoiceBuilder, at: number, chord: readonly number[], gain: number, hold: number, decay: number) {
  const filter = v.filter('lowpass', 600, 1.4, v.out)
  const begin = v.time(at)
  filter.frequency.setValueAtTime(v.hz(600), begin)
  filter.frequency.exponentialRampToValueAtTime(v.hz(4200), begin + v.span(0.04))
  filter.frequency.exponentialRampToValueAtTime(v.hz(1400), begin + v.span(0.04 + hold + decay))
  for (const freq of chord) {
    for (const detune of [-7, 6]) {
      const shape = { at, detune, attack: 0.024, hold, decay, type: 'sawtooth' } as const
      v.tone({ ...shape, freq: freq * 0.955, to: freq, glide: 0.045, gain, into: filter })
    }
  }
  // Breath at the front of the note.
  v.noise({ at, attack: 0.012, decay: 0.07, gain: gain * 0.9, filter: 'bandpass', freq: 1700, q: 0.8 })
}

const fiestaBuffers = new WeakMap<BaseAudioContext, AudioBuffer>()

/** The band's loop, rendered once per audio context on first use. */
function fiestaBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = fiestaBuffers.get(ctx)
  if (!buffer) {
    const data = fiestaSamples()
    buffer = ctx.createBuffer(1, data.length, FIESTA_RATE)
    buffer.getChannelData(0).set(data)
    fiestaBuffers.set(ctx, buffer)
  }
  return buffer
}

const gritoBuffers = new WeakMap<BaseAudioContext, Map<Grito, AudioBuffer>>()

/** A skeleton shout (gritos.ts). */
function shout(name: Grito, level: number): SoundDef {
  return {
    level,
    reverb: 0.22,
    maxVoices: 1,
    minGapMs: 250,
    jitter: 0.025,
    build(v) {
      let cache = gritoBuffers.get(v.mixer.ctx)
      if (!cache) gritoBuffers.set(v.mixer.ctx, (cache = new Map()))
      let buffer = cache.get(name)
      if (!buffer) {
        const data = gritoSamples(name)
        buffer = v.mixer.ctx.createBuffer(1, data.length, GRITO_RATE)
        buffer.getChannelData(0).set(data)
        cache.set(name, buffer)
      }
      v.once(buffer, v.out)
    },
  }
}

// Note frequencies (equal temperament).
const C3 = 130.81
const F2 = 87.31
const G2 = 98
const C4 = 261.63
const Cs5 = 554.37
const D4 = 293.66
const E4 = 329.63
const F4 = 349.23
const Fs4 = 369.99
const G4 = 392
const A4 = 440
const B4 = 493.88
const C5 = 523.25
const D5 = 587.33
const E5 = 659.25
const F5 = 698.46
const G5 = 783.99
const A5 = 880
const B5 = 987.77
const C6 = 1046.5
const D6 = 1174.66
const E6 = 1318.51
const Fs6 = 1479.98
const G6 = 1567.98
const Gs6 = 1661.22
const A6 = 1760
const B6 = 1975.53
const C7 = 2093
const E7 = 2637.02

// ---- the table ----------------------------------------------------------------

export const SOUNDS: Record<SfxName, SoundDef> = {
  'ui-tap': {
    level: 0.99,
    reverb: 0.03,
    maxVoices: 3,
    minGapMs: 35,
    jitter: 0.02,
    build(v) {
      v.tone({ freq: 1180, to: 820, attack: 0.001, decay: 0.05, gain: 0.32 })
      v.tone({ freq: 420, to: 300, decay: 0.04, gain: 0.16 })
      v.noise({ attack: 0.0004, decay: 0.01, gain: 0.14, filter: 'bandpass', freq: 3800 })
    },
  },

  'chip-place': {
    level: 1.35,
    reverb: 0.09,
    maxVoices: 5,
    minGapMs: 35,
    jitter: 0.045,
    build(v) {
      clay(v, 0, 1)
      clay(v, v.between(0.024, 0.036), 0.36, 1.08)
      // Felt under the chip.
      v.noise({ decay: 0.05, gain: 0.16, filter: 'lowpass', freq: 420 })
    },
  },

  'chip-stack': {
    level: 0.52,
    reverb: 0.1,
    maxVoices: 3,
    minGapMs: 60,
    jitter: 0.03,
    build(v) {
      const hits = [0, 0.058, 0.108, 0.152, 0.19]
      hits.forEach((at, i) => {
        const when = at + v.between(0, 0.008)
        clay(v, when, 0.55 + i * 0.1, 0.94 + i * 0.032 + v.between(-0.02, 0.02))
        clay(v, when + v.between(0.009, 0.016), 0.2, 1.15)
      })
    },
  },

  'chip-collect': {
    level: 0.52,
    reverb: 0.13,
    maxVoices: 2,
    minGapMs: 90,
    jitter: 0.03,
    build(v) {
      // The rake across the felt, then chips tumbling into a pile.
      v.noise({ attack: 0.1, hold: 0.12, decay: 0.28, gain: 0.26, filter: 'bandpass', freq: 1100, to: 2500, q: 0.7, source: 'rustle' })
      for (let i = 0; i < 12; i++) {
        clay(v, 0.025 + i * 0.033 + v.between(0, 0.024), v.between(0.28, 0.72), v.between(0.88, 1.22))
      }
      clay(v, 0.46, 0.8, 0.98)
      clay(v, 0.505, 0.55, 1.07)
    },
  },

  'card-deal': {
    level: 1.07,
    reverb: 0.08,
    maxVoices: 4,
    minGapMs: 45,
    jitter: 0.06,
    build(v) {
      v.noise({ attack: 0.04, decay: 0.11, gain: 0.5, filter: 'bandpass', freq: 2300, to: 5400, q: 0.75, source: 'rustle' })
      v.noise({ attack: 0.03, decay: 0.09, gain: 0.12, filter: 'highpass', freq: 6500, source: 'rustle' })
      // Landing.
      v.noise({ at: 0.098, decay: 0.045, gain: 0.45, filter: 'lowpass', freq: 1150 })
      v.noise({ at: 0.098, attack: 0.0005, decay: 0.016, gain: 0.26, filter: 'bandpass', freq: 2500, q: 1.1 })
      v.tone({ at: 0.098, freq: 185, to: 115, decay: 0.06, gain: 0.14 })
    },
  },

  'card-flip': {
    level: 0.7,
    reverb: 0.09,
    maxVoices: 4,
    minGapMs: 45,
    jitter: 0.05,
    build(v) {
      v.noise({ attack: 0.055, decay: 0.05, gain: 0.34, filter: 'bandpass', freq: 1400, to: 4700, q: 0.9, source: 'rustle' })
      // Snap as the card turns over and meets the felt.
      v.noise({ at: 0.088, attack: 0.0004, decay: 0.022, gain: 0.66, filter: 'bandpass', freq: 3300, q: 1.2 })
      v.noise({ at: 0.088, attack: 0.0004, decay: 0.01, gain: 0.24, filter: 'highpass', freq: 6200 })
      v.noise({ at: 0.093, decay: 0.05, gain: 0.34, filter: 'lowpass', freq: 750 })
    },
  },

  'card-slide': {
    level: 0.85,
    reverb: 0.07,
    maxVoices: 3,
    minGapMs: 60,
    jitter: 0.06,
    build(v) {
      v.noise({ attack: 0.075, hold: 0.07, decay: 0.17, gain: 0.4, filter: 'bandpass', freq: 1800, to: 3100, q: 0.65, source: 'rustle' })
      v.noise({ attack: 0.06, hold: 0.05, decay: 0.2, gain: 0.17, filter: 'lowpass', freq: 620, source: 'rustle' })
    },
  },

  'check-knock': {
    level: 0.5,
    reverb: 0.12,
    maxVoices: 2,
    minGapMs: 140,
    jitter: 0.03,
    build(v) {
      knock(v, 0, 1)
      knock(v, 0.15, 0.8)
    },
  },

  'turn-alert': {
    level: 0.49,
    reverb: 0.28,
    maxVoices: 1,
    minGapMs: 400,
    build(v) {
      bell(v, 0, A5, 0.3, 0.6)
      bell(v, 0.15, E6, 0.26, 0.85)
    },
  },

  'slot-button': {
    level: 1.45,
    reverb: 0.08,
    maxVoices: 2,
    minGapMs: 70,
    jitter: 0.015,
    build(v) {
      v.noise({ attack: 0.0005, decay: 0.016, gain: 0.5, filter: 'bandpass', freq: 2100, q: 1 })
      v.tone({ freq: 195, to: 86, glide: 0.06, decay: 0.11, gain: 0.6 })
      v.modes(
        0,
        [
          [630, 0.18, 0.05],
          [1450, 0.1, 0.03],
        ],
        1,
      )
      v.noise({ at: 0.078, attack: 0.0005, decay: 0.011, gain: 0.22, filter: 'bandpass', freq: 3400, q: 1.2 })
      v.tone({ at: 0.012, freq: E5, to: B5, glide: 0.07, attack: 0.008, decay: 0.12, gain: 0.07 })
    },
  },

  'slot-spin': {
    level: 0.3,
    reverb: 0.06,
    loop: true,
    maxVoices: 1,
    minGapMs: 0,
    build(v) {
      // Motor hum.
      const hum = v.filter('lowpass', 340, 0.7, v.gain(0.13, v.out))
      v.drone('sawtooth', 55, hum)
      v.drone('triangle', 110.6, hum)
      // Reel whirr, pulsing as symbols pass.
      const whirrAmp = v.gain(0.17, v.out)
      const whirr = v.filter('bandpass', 950, 0.9, whirrAmp)
      v.cycle(v.mixer.white, whirr)
      v.lfo(RATCHET_HZ, 0.075, whirrAmp.gain)
      v.lfo(0.7, v.hz(130), whirr.frequency)
      // Detent clicks.
      v.cycle(v.mixer.ratchet, v.gain(0.3, v.out))
    },
  },

  'slot-reel-stop': {
    level: 1.3,
    reverb: 0.12,
    maxVoices: 5,
    minGapMs: 45,
    jitter: 0.025,
    build(v) {
      thunk(v, 0, 1)
    },
  },

  'slot-anticipation': {
    level: 0.46,
    reverb: 0.25,
    loop: true,
    maxVoices: 1,
    minGapMs: 0,
    build(v) {
      const rise = v.time(4.5)
      // Tremolo whose speed and brightness climb with the pitch.
      const tremolo = v.gain(0.72, v.out)
      const rate = v.lfo(6, 0.28, tremolo.gain)
      rate.frequency.linearRampToValueAtTime(v.hz(12.5), rise)

      const filter = v.filter('lowpass', 520, 2.2, tremolo)
      filter.frequency.setValueAtTime(v.hz(520), v.start)
      filter.frequency.exponentialRampToValueAtTime(v.hz(2600), rise)

      const strings = v.gain(0.055, filter)
      for (const [freq, detune] of [
        [220, -9],
        [220, 8],
        [329.63, -5],
        [440, 6],
      ] as const) {
        const osc = v.drone('sawtooth', freq, strings)
        osc.detune.setValueAtTime(detune, v.start)
        osc.detune.linearRampToValueAtTime(detune + 700, rise)
      }

      const sub = v.drone('sine', 55, v.gain(0.14, tremolo))
      sub.frequency.setValueAtTime(v.hz(55), v.start)
      sub.frequency.exponentialRampToValueAtTime(v.hz(82.4), rise)

      const airAmp = v.gain(0, tremolo)
      airAmp.gain.setValueAtTime(0.008, v.start)
      airAmp.gain.linearRampToValueAtTime(0.07, rise)
      v.cycle(v.mixer.rustle, v.filter('highpass', 6000, 0.7, airAmp))
    },
  },

  'slot-scatter': {
    level: 0.57,
    reverb: 0.32,
    maxVoices: 3,
    minGapMs: 90,
    build(v) {
      ;[E6, Gs6, B6, E7].forEach((freq, i) => bell(v, i * 0.065, freq, 0.2 - i * 0.022, 0.75))
      mallet(v, 0, E4, 0.2, 0.7)
      mallet(v, 0.065, B4, 0.12, 0.6)
      v.tone({ freq: 140, to: 70, decay: 0.18, gain: 0.3 })
      shimmer(v, 0.04, 0.18, 0.7, 0.07)
    },
  },

  /**
   * Original synth: the skeletal mariachi band's little motif when a calavera
   * cluster drops. A short trumpet call over shaker and a tambor tap — inspired
   * by the theme, not a copy of the commercial game's soundtrack.
   */
  'skull-chorus': {
    level: 0.5,
    reverb: 0.32,
    maxVoices: 2,
    minGapMs: 280,
    build(v) {
      const notes = [E5, G5, A5, B5]
      notes.forEach((freq, i) => {
        const at = i * 0.085
        brass(v, at, [freq], 0.075, 0.04, 0.2)
        mallet(v, at, freq * 2, 0.09, 0.28)
      })
      brass(v, 0.36, [E5, A5, E6], 0.06, 0.16, 0.5)
      tambor(v, 0, 145, 0.4)
      for (let i = 0; i < 6; i += 1) shaker(v, i * 0.07, 0.09 + i * 0.015)
    },
  },

  /** A skull cluster bursting: the pop, bones clattering, a brass stab. */
  'skull-burst': {
    level: 1,
    reverb: 0.24,
    maxVoices: 3,
    minGapMs: 70,
    build(v) {
      v.tone({ freq: 300, to: 940, glide: 0.045, attack: 0.002, decay: 0.08, gain: 0.24 })
      v.noise({ attack: 0.0006, decay: 0.09, gain: 0.3, filter: 'bandpass', freq: 1500, to: 500, q: 0.7 })
      tambor(v, 0, 150, 0.55)
      // Ribs and knuckles: short hollow knocks tumbling down.
      ;[G6, D6, B5, E6, A5, D6].forEach((freq, i) => {
        v.modes(
          0.03 + i * 0.034 + v.between(0, 0.012),
          [
            [freq, 0.3, 0.075],
            [freq * 2.76, 0.1, 0.028],
          ],
          1 - i * 0.1,
        )
      })
      brass(v, 0.012, [G4, B4, D5, G5], 0.05, 0.11, 0.26)
      shaker(v, 0.05, 0.35)
    },
  },

  'voice-hey': shout('hey', 0.36),
  'voice-ole': shout('ole', 0.36),
  'voice-orale': shout('orale', 0.36),
  'voice-ajua': shout('ajua', 0.4),
  'voice-ayayay': shout('ayayay', 0.4),
  'voice-ay': shout('ay', 0.36),
  'voice-laugh': shout('laugh', 0.4),

  /** The skeleton band's own ranchera (fiesta.ts), looping while the reels work. */
  'fiesta-loop': {
    level: 0.2,
    reverb: 0.12,
    loop: true,
    music: true,
    maxVoices: 1,
    minGapMs: 0,
    build(v) {
      v.cycle(fiestaBuffer(v.mixer.ctx), v.out, 1, 0)
    },
  },

  /** Original synth: a fiesta sting for jumping straight into the bonus. */
  'bonus-buy': {
    level: 0.62,
    reverb: 0.3,
    maxVoices: 1,
    minGapMs: 500,
    build(v) {
      for (let i = 0; i < 14; i += 1) shaker(v, i * 0.055, 0.1 + i * 0.02)
      tambor(v, 0, 120, 0.55)
      ;[E4, A4, Cs5, E5].forEach((freq, i) => {
        const at = i * 0.12
        brass(v, at, [freq], 0.08, 0.05, 0.16)
        mallet(v, at, freq * 2, 0.12, 0.32)
      })
      const hit = 0.5
      brass(v, hit, [A4, Cs5, E5, A5], 0.075, 0.28, 0.7)
      tambor(v, hit, 95, 0.85)
      bell(v, hit + 0.05, E6, 0.14, 0.9)
      shimmer(v, hit, 0.16, 0.85, 0.06)
    },
  },

  coin: {
    level: 0.81,
    reverb: 0.14,
    maxVoices: 6,
    minGapMs: 40,
    jitter: 0.07,
    build(v) {
      metal(v, 0, 0.85)
      metal(v, v.between(0.038, 0.055), 0.45, 1.19)
    },
  },

  'win-small': {
    level: 0.58,
    reverb: 0.25,
    maxVoices: 2,
    minGapMs: 150,
    build(v) {
      mallet(v, 0, G5, 0.26, 0.45)
      mallet(v, 0.09, C6, 0.26, 0.5)
      mallet(v, 0.18, E6, 0.3, 0.75)
      pad(v, 0, [C4, E4, G4], 0.028, { attack: 0.09, hold: 0.15, decay: 0.55, cutoff: 1900 })
      v.tone({ at: 0.18, freq: C3, attack: 0.01, decay: 0.55, gain: 0.14 })
      shimmer(v, 0.18, 0.08, 0.45, 0.035)
    },
  },

  'win-big': {
    level: 0.6,
    reverb: 0.3,
    maxVoices: 1,
    minGapMs: 500,
    build(v) {
      ;[C5, E5, G5, C6, E6, G6].forEach((freq, i) => mallet(v, i * 0.1, freq, 0.2, 0.6))
      for (const [i, freq] of [C6, E6, G6].entries()) mallet(v, 0.66 + i * 0.012, freq, 0.18, 1.4)
      bell(v, 0.66, C7, 0.07, 1.2)
      pad(v, 0, [F4, A4, C5], 0.02, { attack: 0.12, hold: 0.25, decay: 0.35, cutoff: 1800 })
      pad(v, 0.62, [C4, E4, G4, C5], 0.028, { attack: 0.14, hold: 0.55, decay: 1.05, cutoff: 2600 })
      v.tone({ at: 0.62, freq: C3, attack: 0.012, decay: 1.2, gain: 0.26 })
      v.tone({ at: 0.62, freq: 110, to: 48, decay: 0.35, gain: 0.3 })
      coinShower(v, 0.68, 1.5, 8, 0.17)
      shimmer(v, 0.62, 0.25, 1.3, 0.05)
    },
  },

  'win-huge': {
    level: 0.61,
    reverb: 0.34,
    maxVoices: 1,
    minGapMs: 800,
    build(v) {
      const boom = (at: number, gain: number) => {
        v.tone({ at, freq: 105, to: 40, glide: 0.3, decay: 0.75, gain })
        v.noise({ at, decay: 0.2, gain: gain * 0.55, filter: 'lowpass', freq: 900 })
      }
      const chord = (at: number, notes: readonly number[], decay: number) => {
        notes.forEach((freq, i) => mallet(v, at + i * 0.014, freq, 0.15, decay))
      }
      boom(0, 0.45)
      ;[G4, C5, E5, G5].forEach((freq, i) => mallet(v, i * 0.1, freq, 0.18, 0.4))
      // IV - V - I
      chord(0.42, [F5, A5, C6], 0.6)
      pad(v, 0.42, [F4, A4, C5], 0.026, { attack: 0.05, hold: 0.25, decay: 0.25, cutoff: 2400 })
      v.tone({ at: 0.42, freq: F2, attack: 0.012, decay: 0.5, gain: 0.24 })
      chord(0.86, [G5, B5, D6], 0.6)
      pad(v, 0.86, [G4, B4, D5], 0.026, { attack: 0.05, hold: 0.3, decay: 0.25, cutoff: 2800 })
      v.tone({ at: 0.86, freq: G2, attack: 0.012, decay: 0.55, gain: 0.24 })
      boom(1.36, 0.55)
      chord(1.36, [C6, E6, G6, C7], 1.9)
      pad(v, 1.36, [C4, G4, C5, E5, G5], 0.024, { attack: 0.08, hold: 1.1, decay: 1.5, cutoff: 3200 })
      v.tone({ at: 1.36, freq: C3 / 2, attack: 0.015, decay: 1.9, gain: 0.26 })
      v.tone({ at: 1.36, freq: C3, attack: 0.015, decay: 1.6, gain: 0.18 })
      // Cymbal wash.
      v.noise({ at: 1.36, attack: 0.008, decay: 1.5, gain: 0.13, filter: 'bandpass', freq: 5200, q: 0.4 })
      ;[G5, C6, E6, G6, E6, G6, C7, E7].forEach((freq, i) => bell(v, 1.62 + i * 0.12, freq, 0.085, 0.7))
      coinShower(v, 1.45, 3.3, 22, 0.16)
      shimmer(v, 1.36, 0.5, 2.2, 0.055)
    },
  },

  lose: {
    level: 0.47,
    reverb: 0.22,
    maxVoices: 1,
    minGapMs: 250,
    build(v) {
      // A gentle falling minor third, muted rather than mocking.
      const soft = v.filter('lowpass', 1100, 0.5, v.out)
      v.tone({ freq: E4 * 0.944, type: 'triangle', attack: 0.025, decay: 0.38, gain: 0.3, into: soft })
      v.tone({ freq: E4 * 0.472, attack: 0.03, decay: 0.4, gain: 0.16 })
      v.tone({ at: 0.2, freq: C4, type: 'triangle', attack: 0.03, decay: 0.62, gain: 0.3, into: soft })
      v.tone({ at: 0.2, freq: C4 / 2, attack: 0.035, decay: 0.7, gain: 0.22 })
    },
  },

  'wheel-tick': {
    level: 1.1,
    reverb: 0.08,
    maxVoices: 4,
    minGapMs: 28,
    jitter: 0.035,
    build(v) {
      // Leather flapper snapping off a peg.
      v.noise({ attack: 0.0004, decay: 0.014, gain: 0.65, filter: 'bandpass', freq: 2800, q: 1.4 })
      v.modes(
        0,
        [
          [1090, 0.34, 0.03],
          [2370, 0.17, 0.018],
        ],
        1,
      )
      v.tone({ freq: 310, to: 175, decay: 0.028, gain: 0.24 })
    },
  },

  'wheel-spin': {
    level: 0.35,
    reverb: 0.1,
    loop: true,
    maxVoices: 1,
    minGapMs: 0,
    build(v) {
      // Bearing rumble and moving air. Peg ticks are played separately.
      const rumbleAmp = v.gain(0.34, v.out)
      v.cycle(v.mixer.white, v.filter('lowpass', 170, 0.9, rumbleAmp))
      v.lfo(2.3, 0.08, rumbleAmp.gain)
      const airAmp = v.gain(0.11, v.out)
      const air = v.filter('bandpass', 620, 0.8, airAmp)
      v.cycle(v.mixer.white, air, 0.87)
      v.lfo(1.4, v.hz(190), air.frequency)
      v.lfo(1.4, 0.035, airAmp.gain)
      const axle = v.gain(0.05, v.out)
      v.drone('sine', 73, axle)
      v.drone('sine', 74.7, axle)
    },
  },

  'topslot-stop': {
    level: 1.03,
    reverb: 0.24,
    maxVoices: 2,
    minGapMs: 90,
    jitter: 0.01,
    build(v) {
      thunk(v, 0, 0.85)
      bell(v, 0.035, E5, 0.17, 0.75)
      bell(v, 0.035, B5, 0.11, 0.65)
    },
  },

  'bonus-intro': {
    level: 0.58,
    reverb: 0.32,
    maxVoices: 1,
    minGapMs: 800,
    build(v) {
      // Riser.
      v.noise({ attack: 0.74, decay: 0.09, gain: 0.32, filter: 'bandpass', freq: 320, to: 5200, q: 1.8 })
      const sweep = v.filter('lowpass', 1500, 0.7, v.out)
      v.tone({ freq: D4 / 2, to: D4 * 2, glide: 0.74, type: 'sawtooth', attack: 0.65, decay: 0.1, gain: 0.07, into: sweep })
      ;[D5, E5, Fs4 * 2, A5, B5].forEach((freq, i) => mallet(v, 0.14 + i * 0.12, freq, 0.07 + i * 0.022, 0.3))
      // Arrival.
      const hit = 0.76
      v.tone({ at: hit, freq: 120, to: 38, glide: 0.35, decay: 0.8, gain: 0.55 })
      v.noise({ at: hit, decay: 0.28, gain: 0.34, filter: 'lowpass', freq: 1700 })
      pad(v, hit, [D4, Fs4, A4, D5], 0.034, { attack: 0.02, hold: 0.45, decay: 1.0, cutoff: 3000 })
      ;[D6, Fs6, A6].forEach((freq, i) => bell(v, hit + i * 0.05, freq, 0.13, 1.1))
      v.noise({ at: hit, attack: 0.006, decay: 0.9, gain: 0.1, filter: 'bandpass', freq: 5600, q: 0.45 })
      shimmer(v, hit, 0.2, 1.1, 0.05)
    },
  },

  'coin-flip': {
    level: 0.78,
    reverb: 0.2,
    maxVoices: 2,
    minGapMs: 120,
    jitter: 0.03,
    build(v) {
      // Thumb strike, then the ring fluttering as the coin turns in the air.
      v.noise({ attack: 0.0005, decay: 0.022, gain: 0.35, filter: 'bandpass', freq: 1800, q: 1 })
      metal(v, 0, 0.4)
      const flutter = v.gain(0.55, v.out)
      // The wobble stops with the ring so the voice can end.
      const spin = v.lfo(25, 0.45, flutter.gain, 1)
      spin.frequency.setValueAtTime(spin.frequency.value, v.start)
      spin.frequency.linearRampToValueAtTime(spin.frequency.value * 0.6, v.time(0.9))
      v.modes(
        0.004,
        [
          [2640, 0.3, 0.85],
          [2668, 0.14, 0.75],
          [4190, 0.15, 0.6],
          [5930, 0.07, 0.4],
        ],
        1,
        1,
        flutter,
      )
      v.noise({ attack: 0.2, decay: 0.45, gain: 0.1, filter: 'bandpass', freq: 800, to: 1900, q: 0.8, into: flutter })
    },
  },

  'peg-hit': {
    level: 1.1,
    reverb: 0.17,
    maxVoices: 6,
    minGapMs: 28,
    jitter: 0.11,
    build(v) {
      v.noise({ attack: 0.0004, decay: 0.009, gain: 0.26, filter: 'bandpass', freq: 4100, q: 1.2 })
      v.modes(
        0,
        [
          [540, 0.14, 0.04],
          [1570, 0.4, 0.13],
          [2720, 0.16, 0.07],
          [4390, 0.06, 0.03],
        ],
        1,
      )
    },
  },

  'tile-flip': {
    level: 0.48,
    reverb: 0.13,
    maxVoices: 6,
    minGapMs: 30,
    jitter: 0.07,
    build(v) {
      v.noise({ attack: 0.04, decay: 0.045, gain: 0.2, filter: 'bandpass', freq: 850, to: 2500, q: 0.9, source: 'rustle' })
      v.noise({ at: 0.068, attack: 0.0005, decay: 0.016, gain: 0.4, filter: 'bandpass', freq: 2400, q: 1.1 })
      v.modes(
        0.068,
        [
          [685, 0.38, 0.065],
          [1630, 0.19, 0.038],
          [3090, 0.07, 0.018],
        ],
        1,
      )
      v.tone({ at: 0.068, freq: 220, to: 140, decay: 0.05, gain: 0.2 })
    },
  },

  'tile-drop': {
    level: 0.63,
    reverb: 0.1,
    maxVoices: 6,
    minGapMs: 40,
    jitter: 0.07,
    build(v) {
      shaker(v, 0, 0.6)
      tambor(v, v.between(0.026, 0.036), 215, 0.75)
      shaker(v, v.between(0.075, 0.09), 0.25)
    },
  },

  'wild-boom': {
    level: 1.1,
    reverb: 0.28,
    maxVoices: 2,
    minGapMs: 110,
    jitter: 0.03,
    build(v) {
      // Crack of the fuse going off.
      v.noise({ attack: 0.0006, decay: 0.05, gain: 0.35, filter: 'bandpass', freq: 1900, q: 0.7 })
      v.tone({ freq: 110, to: 33, glide: 0.4, attack: 0.004, decay: 0.95, gain: 0.7 })
      // Upper body, so the hit still reads on small speakers.
      v.tone({ type: 'triangle', freq: 190, to: 58, glide: 0.22, attack: 0.003, decay: 0.42, gain: 0.34 })
      v.noise({ attack: 0.006, decay: 0.7, gain: 0.55, filter: 'lowpass', freq: 900, to: 90 })
      // Falling debris.
      v.noise({ at: 0.06, attack: 0.04, decay: 0.55, gain: 0.1, filter: 'bandpass', freq: 3200, to: 900, q: 0.6, source: 'rustle' })
    },
  },

  'multiplier-up': {
    level: 0.6,
    reverb: 0.24,
    maxVoices: 3,
    minGapMs: 70,
    build(v) {
      v.tone({ freq: E5, to: B5, glide: 0.09, attack: 0.006, decay: 0.2, gain: 0.26 })
      v.tone({ freq: E5 * 2, to: B5 * 2, glide: 0.09, attack: 0.006, decay: 0.12, gain: 0.07 })
      bell(v, 0.085, E6, 0.24, 0.45)
    },
  },

  'free-spins': {
    level: 0.57,
    reverb: 0.28,
    maxVoices: 1,
    minGapMs: 800,
    build(v) {
      // Three pickup notes climbing to a held chord, over maracas and drum.
      ;[E4, A4, Cs5].forEach((freq, i) => {
        const at = i * 0.14
        brass(v, at, [freq], 0.13, 0.05, 0.12)
        mallet(v, at, freq * 2, 0.1, 0.3)
        tambor(v, at, 150 + i * 25, 0.45)
      })
      brass(v, 0.44, [E5], 0.08, 0.09, 0.12)
      const arrive = 0.64
      brass(v, arrive, [A4, Cs5, E5, A5], 0.055, 0.5, 0.65)
      tambor(v, arrive, 110, 0.8)
      v.tone({ at: arrive, freq: A4 / 4, attack: 0.012, decay: 0.95, gain: 0.24 })
      ;[A5, Cs5 * 2, E6, A6].forEach((freq, i) => bell(v, arrive + 0.08 + i * 0.085, freq, 0.09, 0.8))
      // Shaker roll that swells into the arrival.
      for (let i = 0; i < 11; i++) shaker(v, i * 0.058, 0.14 + i * 0.022)
      shimmer(v, arrive, 0.2, 1.1, 0.045)
    },
  },
}
