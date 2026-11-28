/**
 * Shared output graph and generated sample material. Works on any
 * BaseAudioContext, so the same graph renders offline for verification.
 *
 *   voices -> input -> compressor -> trim -> soft clip -> output (mute) -> speakers
 *   voices -> reverbSend -> convolver -> return -> input
 */

/** Symbols passing per second in the slot spin loop. */
export const RATCHET_HZ = 13

export interface Mixer {
  readonly ctx: BaseAudioContext
  readonly input: AudioNode
  readonly reverbSend: AudioNode
  /** Flat noise. */
  readonly white: AudioBuffer
  /** Noise with a grainy random envelope: paper and felt friction. */
  readonly rustle: AudioBuffer
  /** Exactly one second of evenly spaced soft clicks, seamless when looped. */
  readonly ratchet: AudioBuffer
  setMuted(muted: boolean): void
  dispose(): void
}

export type Random = () => number

/** Small deterministic generator (mulberry32). */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function whiteNoise(length: number, random: Random): Float32Array {
  const data = new Float32Array(length)
  for (let i = 0; i < length; i++) data[i] = random() * 2 - 1
  return data
}

export function rustleNoise(length: number, sampleRate: number, random: Random): Float32Array {
  const data = new Float32Array(length)
  const smoothing = 1 - Math.exp(-1 / (sampleRate * 0.0006))
  let target = 0.5
  let level = 0.5
  let remaining = 0
  for (let i = 0; i < length; i++) {
    if (remaining <= 0) {
      const r = random()
      target = 0.12 + 0.88 * r * r
      remaining = Math.floor(sampleRate * (0.0015 + random() * 0.005))
    }
    remaining -= 1
    level += (target - level) * smoothing
    data[i] = (random() * 2 - 1) * level
  }
  return data
}

export function ratchetLoop(sampleRate: number, random: Random): Float32Array {
  const data = new Float32Array(sampleRate)
  const clickLength = Math.floor(sampleRate * 0.03)
  for (let k = 0; k < RATCHET_HZ; k++) {
    const start = Math.round((k * sampleRate) / RATCHET_HZ)
    const strength = 0.65 + random() * 0.35
    const pitch = 1500 + random() * 350
    let smooth = 0
    for (let i = 0; i < clickLength && start + i < data.length; i++) {
      const t = i / sampleRate
      smooth += 0.45 * (random() * 2 - 1 - smooth)
      const attack = Math.min(1, t / 0.0008)
      data[start + i] +=
        strength *
        attack *
        (smooth * Math.exp(-t / 0.0022) +
          0.45 * Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t / 0.0045) +
          0.35 * Math.sin(2 * Math.PI * 210 * t) * Math.exp(-t / 0.007))
    }
  }
  return data
}

/**
 * Stereo room impulse: short pre-delay, decorrelated noise that decays by 60 dB
 * over `seconds` and darkens as it goes. Each channel has unit energy.
 */
export function roomImpulse(sampleRate: number, seconds: number, random: Random): [Float32Array, Float32Array] {
  const length = Math.max(1, Math.floor(sampleRate * seconds))
  const preDelay = Math.floor(sampleRate * 0.012)
  const channel = () => {
    const data = new Float32Array(length)
    let low = 0
    let energy = 0
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / sampleRate
      const progress = i / length
      const cutoff = 6500 * Math.pow(1300 / 6500, progress)
      const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate)
      low += a * (random() * 2 - 1 - low)
      const onset = Math.min(1, t / 0.006)
      const tail = Math.min(1, (length - 1 - i) / (sampleRate * 0.05))
      const sample = low * onset * tail * Math.exp((-6.9 * t) / seconds)
      data[i] = sample
      energy += sample * sample
    }
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0
    for (let i = 0; i < length; i++) data[i] *= scale
    return data
  }
  return [channel(), channel()]
}

/** Transparent below `knee`, then bends smoothly and never exceeds `ceiling`. */
export function softClipCurve(knee = 0.72, ceiling = 0.97, size = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(size)
  const room = ceiling - knee
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1
    const magnitude = Math.abs(x)
    const shaped = magnitude <= knee ? magnitude : knee + room * Math.tanh((magnitude - knee) / room)
    curve[i] = Math.sign(x) * shaped
  }
  return curve
}

function bufferFrom(ctx: BaseAudioContext, channels: Float32Array[]): AudioBuffer {
  const buffer = ctx.createBuffer(channels.length, channels[0]!.length, ctx.sampleRate)
  channels.forEach((data, index) => buffer.getChannelData(index).set(data))
  return buffer
}

export function createMixer(ctx: BaseAudioContext, muted = false): Mixer {
  const random = seededRandom(0x1e6ac7)
  const sr = ctx.sampleRate

  const input = ctx.createGain()
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -14
  compressor.knee.value = 8
  compressor.ratio.value = 6
  compressor.attack.value = 0.003
  compressor.release.value = 0.22
  // Overall level, after the compressor's built-in make-up gain.
  const trim = ctx.createGain()
  trim.gain.value = 1
  const clip = ctx.createWaveShaper()
  clip.curve = softClipCurve()
  const output = ctx.createGain()
  output.gain.value = muted ? 0 : 1

  input.connect(compressor)
  compressor.connect(trim)
  trim.connect(clip)
  clip.connect(output)
  output.connect(ctx.destination)

  const reverbSend = ctx.createGain()
  const lowCut = ctx.createBiquadFilter()
  lowCut.type = 'highpass'
  lowCut.frequency.value = 220
  const convolver = ctx.createConvolver()
  convolver.normalize = false
  convolver.buffer = bufferFrom(ctx, roomImpulse(sr, 1.6, random))
  const reverbReturn = ctx.createGain()
  reverbReturn.gain.value = 0.75

  reverbSend.connect(lowCut)
  lowCut.connect(convolver)
  convolver.connect(reverbReturn)
  reverbReturn.connect(input)

  return {
    ctx,
    input,
    reverbSend,
    white: bufferFrom(ctx, [whiteNoise(sr * 3, random)]),
    rustle: bufferFrom(ctx, [rustleNoise(sr * 3, sr, random)]),
    ratchet: bufferFrom(ctx, [ratchetLoop(sr, random)]),
    setMuted(next) {
      const now = ctx.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(output.gain.value, now)
      output.gain.linearRampToValueAtTime(next ? 0 : 1, now + 0.04)
    },
    dispose() {
      for (const node of [input, compressor, trim, clip, output, reverbSend, lowCut, convolver, reverbReturn]) {
        node.disconnect()
      }
    },
  }
}
