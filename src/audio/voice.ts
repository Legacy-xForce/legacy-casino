/** One playing sound: the synthesis primitives recipes are written with, and its lifetime. */
import type { SfxName, SfxOptions } from './index'
import type { Mixer, Random } from './mixer'
import { SOUNDS } from './sounds'

/** Shared envelope fields. All times are seconds, relative to the start of the voice. */
interface Envelope {
  at?: number
  attack?: number
  hold?: number
  /** Time to fall by 60 dB after attack and hold. */
  decay: number
  gain: number
  /** Node to feed instead of the voice output. */
  into?: AudioNode
}

export interface NoiseSpec extends Envelope {
  source?: 'white' | 'rustle'
  filter: BiquadFilterType
  freq: number
  /** Filter sweeps to this frequency over the life of the burst. */
  to?: number
  q?: number
}

export interface ToneSpec extends Envelope {
  freq: number
  type?: OscillatorType
  /** Pitch glides to this frequency over `glide` seconds. */
  to?: number
  glide?: number
  detune?: number
}

/** [frequency, gain, decay] of one resonance. */
export type Mode = readonly [number, number, number]

export interface Voice {
  readonly name: SfxName
  readonly loop: boolean
  /** Context time when the last source finishes; Infinity for loops. */
  readonly endsAt: number
  onEnded: (() => void) | null
  /** Fade out over `fadeSeconds`, then release every node. */
  stop(fadeSeconds: number): void
  /** Cut immediately and release every node. */
  dispose(): void
}

const SILENCE = 0.001
const LOOP_FADE_IN = 0.18

export class VoiceBuilder {
  /** Recipes connect here. */
  readonly out: GainNode
  readonly sources: { node: AudioScheduledSourceNode; end: number }[] = []
  readonly nodes: AudioNode[] = []

  readonly mixer: Mixer
  readonly random: Random
  /** Context time of the start of the voice. */
  readonly start: number
  private readonly speed: number
  private readonly pitch: number

  constructor(mixer: Mixer, random: Random, start: number, speed: number, pitch: number) {
    this.mixer = mixer
    this.random = random
    this.start = start
    this.speed = speed
    this.pitch = pitch
    this.out = this.gain(1)
  }

  /** Context time for a recipe-relative time. */
  time(at: number): number {
    return this.start + at / this.speed
  }

  /** Seconds adjusted for the playback rate. */
  span(seconds: number): number {
    return seconds / this.speed
  }

  /** Frequency adjusted for rate and per-play variation, kept below Nyquist. */
  hz(frequency: number): number {
    return Math.min(Math.max(frequency * this.pitch, 0.01), this.mixer.ctx.sampleRate * 0.45)
  }

  /** Uniform value in [min, max). */
  between(min: number, max: number): number {
    return min + this.random() * (max - min)
  }

  gain(value: number, into?: AudioNode | AudioParam): GainNode {
    const node = this.mixer.ctx.createGain()
    node.gain.value = value
    this.nodes.push(node)
    if (into) node.connect(into as AudioNode)
    return node
  }

  filter(type: BiquadFilterType, frequency: number, q: number, into: AudioNode): BiquadFilterNode {
    const node = this.mixer.ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = this.hz(frequency)
    node.Q.value = q
    node.connect(into)
    this.nodes.push(node)
    return node
  }

  private envelope(param: AudioParam, spec: Envelope): { begin: number; end: number } {
    const begin = this.time(spec.at ?? 0)
    const peak = Math.max(spec.gain, 0.00001)
    const risen = begin + this.span(spec.attack ?? 0.0015)
    const held = risen + this.span(spec.hold ?? 0)
    const faded = held + this.span(spec.decay)
    param.setValueAtTime(0, begin)
    param.linearRampToValueAtTime(peak, risen)
    if (held > risen) param.setValueAtTime(peak, held)
    param.exponentialRampToValueAtTime(peak * SILENCE, faded)
    param.linearRampToValueAtTime(0, faded + 0.004)
    return { begin, end: faded + 0.008 }
  }

  /** A filtered noise burst. */
  noise(spec: NoiseSpec): void {
    const amp = this.gain(0, spec.into ?? this.out)
    const filter = this.filter(spec.filter, spec.freq, spec.q ?? 0.8, amp)
    const { begin, end } = this.envelope(amp.gain, spec)
    if (spec.to !== undefined) {
      filter.frequency.setValueAtTime(this.hz(spec.freq), begin)
      filter.frequency.exponentialRampToValueAtTime(this.hz(spec.to), end)
    }
    const source = this.bufferSource(spec.source === 'rustle' ? this.mixer.rustle : this.mixer.white, filter)
    source.start(begin, this.between(0, source.buffer!.duration - 0.5))
    source.stop(end)
    this.sources.push({ node: source, end })
  }

  /** An enveloped oscillator. */
  tone(spec: ToneSpec): void {
    const amp = this.gain(0, spec.into ?? this.out)
    const { begin, end } = this.envelope(amp.gain, spec)
    const osc = this.oscillator(spec.type ?? 'sine', spec.freq, amp)
    if (spec.detune) osc.detune.value = spec.detune
    if (spec.to !== undefined) {
      osc.frequency.setValueAtTime(this.hz(spec.freq), begin)
      osc.frequency.exponentialRampToValueAtTime(this.hz(spec.to), begin + this.span(spec.glide ?? spec.decay))
    }
    osc.start(begin)
    osc.stop(end)
    this.sources.push({ node: osc, end })
  }

  /** A struck object: several decaying resonances. */
  modes(at: number, modes: readonly Mode[], gain: number, pitch = 1, into?: AudioNode): void {
    for (const [freq, level, decay] of modes) {
      this.tone({ at, freq: freq * pitch, gain: level * gain, decay, attack: 0.0008, into })
    }
  }

  /** An endless oscillator, for loops. */
  drone(type: OscillatorType, frequency: number, into: AudioNode | AudioParam): OscillatorNode {
    const osc = this.oscillator(type, frequency, into)
    osc.start(this.start)
    this.sources.push({ node: osc, end: Infinity })
    return osc
  }

  /** An endlessly repeating buffer, for loops. Starts at a random point unless `offset` is given. */
  cycle(buffer: AudioBuffer, into: AudioNode, playbackRate = 1, offset?: number): AudioBufferSourceNode {
    const source = this.bufferSource(buffer, into)
    source.loop = true
    source.playbackRate.value = playbackRate * this.speed
    source.start(this.start, offset ?? this.between(0, buffer.duration * 0.5))
    this.sources.push({ node: source, end: Infinity })
    return source
  }

  /** A buffer played through once from the start of the voice. */
  once(buffer: AudioBuffer, into: AudioNode): void {
    const source = this.bufferSource(buffer, into)
    source.loop = false
    // The per-play variation moves pitch and length together, as on tape.
    const rate = this.pitch
    source.playbackRate.value = rate
    const end = this.start + buffer.duration / rate + 0.02
    source.start(this.start)
    source.stop(end)
    this.sources.push({ node: source, end })
  }

  /** Add a low-frequency wobble of +/- `depth` to a parameter, until `until` if given. */
  lfo(rate: number, depth: number, target: AudioParam, until?: number): OscillatorNode {
    const amount = this.gain(depth, target)
    const osc = this.mixer.ctx.createOscillator()
    osc.frequency.value = rate * this.speed
    osc.connect(amount)
    osc.start(this.start)
    this.nodes.push(osc)
    const end = until === undefined ? Infinity : this.time(until)
    if (until !== undefined) osc.stop(end)
    this.sources.push({ node: osc, end })
    return osc
  }

  private oscillator(type: OscillatorType, frequency: number, into: AudioNode | AudioParam): OscillatorNode {
    const osc = this.mixer.ctx.createOscillator()
    osc.type = type
    osc.frequency.value = this.hz(frequency)
    osc.connect(into as AudioNode)
    this.nodes.push(osc)
    return osc
  }

  private bufferSource(buffer: AudioBuffer, into: AudioNode): AudioBufferSourceNode {
    const source = this.mixer.ctx.createBufferSource()
    source.buffer = buffer
    // Noise bursts may start near the end of the buffer once rate-stretched.
    source.loop = true
    source.connect(into)
    this.nodes.push(source)
    return source
  }
}

function clamp(value: number | undefined, min: number, max: number, fallback: number): number {
  return value === undefined || !Number.isFinite(value) ? fallback : Math.min(max, Math.max(min, value))
}

export function startVoice(
  mixer: Mixer,
  name: SfxName,
  options: SfxOptions = {},
  random: Random = Math.random,
  when: number = mixer.ctx.currentTime + 0.004,
): Voice {
  const def = SOUNDS[name]
  const { ctx } = mixer
  const rate = clamp(options.rate, 0.25, 4, 1)
  const volume = clamp(options.volume, 0, 2, 1)
  const pan = clamp(options.pan, -1, 1, 0)
  const variation = 1 + (random() * 2 - 1) * (def.jitter ?? 0)

  const builder = new VoiceBuilder(mixer, random, when, rate, rate * variation)
  const intro = builder.gain(1)
  const release = builder.gain(1)
  const level = builder.gain(def.level * volume)
  builder.out.connect(intro)
  intro.connect(release)
  release.connect(level)

  let tail: AudioNode = level
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    builder.nodes.push(panner)
    level.connect(panner)
    tail = panner
  }
  tail.connect(mixer.input)
  if (def.reverb > 0) tail.connect(builder.gain(def.reverb, mixer.reverbSend))

  if (def.loop) {
    intro.gain.setValueAtTime(0, when)
    intro.gain.linearRampToValueAtTime(1, when + LOOP_FADE_IN)
  }
  def.build(builder)

  let disposed = false
  let stopped = false
  let live = builder.sources.length

  const voice: Voice = {
    name,
    loop: def.loop === true,
    endsAt: builder.sources.reduce((latest, source) => Math.max(latest, source.end), when),
    onEnded: null,
    stop(fadeSeconds) {
      if (stopped || disposed) return
      stopped = true
      const now = ctx.currentTime
      const silent = now + Math.max(fadeSeconds, 0.005)
      release.gain.setValueAtTime(1, now)
      release.gain.linearRampToValueAtTime(0, silent)
      for (const { node, end } of builder.sources) node.stop(Math.min(end, silent + 0.01))
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const { node } of builder.sources) {
        node.onended = null
        try {
          node.stop()
        } catch {
          // Already stopped.
        }
      }
      for (const node of builder.nodes) node.disconnect()
      voice.onEnded?.()
    },
  }

  for (const { node } of builder.sources) {
    node.onended = () => {
      live -= 1
      if (live <= 0) voice.dispose()
    }
  }
  return voice
}
