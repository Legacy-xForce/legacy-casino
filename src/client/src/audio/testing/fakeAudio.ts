/**
 * Just enough Web Audio for node tests. It rejects the arguments a real context
 * would throw on, so a bad recipe fails here too.
 */
import type { AudioEnvironment } from '../engine'

function finite(...values: number[]) {
  for (const value of values) {
    if (!Number.isFinite(value)) throw new TypeError(`non-finite audio value ${value}`)
  }
}

function time(value: number) {
  finite(value)
  if (value < 0) throw new RangeError(`negative time ${value}`)
}

export class FakeParam {
  value: number
  constructor(value = 0) {
    this.value = value
  }
  setValueAtTime(value: number, at: number) {
    finite(value)
    time(at)
    return this
  }
  linearRampToValueAtTime(value: number, at: number) {
    return this.setValueAtTime(value, at)
  }
  exponentialRampToValueAtTime(value: number, at: number) {
    if (value <= 0) throw new RangeError('exponential ramp target must be positive')
    return this.setValueAtTime(value, at)
  }
  cancelScheduledValues(at: number) {
    time(at)
    return this
  }
}

export class FakeNode {
  readonly outputs: unknown[] = []
  disconnected = false
  gain = new FakeParam(1)
  frequency = new FakeParam(440)
  detune = new FakeParam()
  playbackRate = new FakeParam(1)
  pan = new FakeParam()
  Q = new FakeParam(1)
  threshold = new FakeParam()
  knee = new FakeParam()
  ratio = new FakeParam()
  attack = new FakeParam()
  release = new FakeParam()
  type = ''
  loop = false
  normalize = true
  buffer: FakeBuffer | null = null
  curve: Float32Array | null = null
  onended: (() => void) | null = null
  startedAt: number | null = null
  stoppedAt = Infinity
  readonly kind: string
  constructor(kind: string) {
    this.kind = kind
  }
  connect<T>(target: T): T {
    if (!target) throw new TypeError('connect needs a target')
    this.outputs.push(target)
    return target
  }
  disconnect() {
    this.disconnected = true
  }
  start(at = 0, offset = 0) {
    time(at)
    time(offset)
    if (this.startedAt !== null) throw new Error('started twice')
    this.startedAt = at
  }
  stop(at = 0) {
    time(at)
    if (this.startedAt === null) throw new Error('stopped before start')
    this.stoppedAt = at
  }
}

export class FakeBuffer {
  private readonly data: Float32Array[]
  readonly length: number
  readonly sampleRate: number
  constructor(channels: number, length: number, sampleRate: number) {
    this.length = length
    this.sampleRate = sampleRate
    this.data = Array.from({ length: channels }, () => new Float32Array(length))
  }
  get duration() {
    return this.length / this.sampleRate
  }
  getChannelData(channel: number) {
    return this.data[channel]!
  }
}

export class FakeContext {
  /** Low rate keeps the generated material quick to build. */
  readonly sampleRate = 8000
  currentTime = 0
  state: AudioContextState = 'suspended'
  /** When false, resume() stays pending, as without a user gesture. */
  allowResume = true
  readonly nodes: FakeNode[] = []
  readonly destination = new FakeNode('destination')

  private make(kind: string) {
    const node = new FakeNode(kind)
    this.nodes.push(node)
    return node
  }
  createGain = () => this.make('gain')
  createOscillator = () => this.make('oscillator')
  createBufferSource = () => this.make('bufferSource')
  createBiquadFilter = () => this.make('filter')
  createStereoPanner = () => this.make('panner')
  createDynamicsCompressor = () => this.make('compressor')
  createWaveShaper = () => this.make('shaper')
  createConvolver = () => this.make('convolver')
  createBuffer = (channels: number, length: number, rate: number) => new FakeBuffer(channels, length, rate)

  async resume() {
    if (this.allowResume) this.state = 'running'
  }
  async suspend() {
    this.state = 'suspended'
  }
  async close() {
    this.state = 'closed'
  }

  /** Move the clock and fire `onended` for sources that finished. */
  advance(seconds: number) {
    this.currentTime += seconds
    for (const node of this.nodes) {
      if (node.startedAt !== null && node.stoppedAt <= this.currentTime && node.onended) {
        const ended = node.onended
        node.onended = null
        ended()
      }
    }
  }
}

export function fakeEnvironment(stored: Record<string, string> = {}) {
  const context = new FakeContext()
  const listeners = new Map<string, Set<() => void>>()
  const of = (type: string) => listeners.get(type) ?? listeners.set(type, new Set()).get(type)!
  const emit = (type: string) => {
    for (const listener of of(type)) listener()
  }
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (type: string, listener: () => void) => void of(type).add(listener),
    removeEventListener: (type: string, listener: () => void) => void of(type).delete(listener),
  }
  let clock = 1000
  let created = 0
  const environment: AudioEnvironment = {
    createContext: () => {
      created += 1
      return context as unknown as AudioContext
    },
    storage: () => ({
      getItem: (key) => stored[key] ?? null,
      setItem: (key, value) => void (stored[key] = value),
    }),
    document: page as unknown as AudioEnvironment['document'],
    now: () => clock,
  }
  return {
    environment,
    context,
    stored,
    get created() {
      return created
    },
    get listenerCount() {
      return [...listeners.values()].reduce((total, set) => total + set.size, 0)
    },
    emit,
    /** Advance both the wall clock and the audio clock (when running). */
    tick(ms: number) {
      clock += ms
      if (context.state === 'running') context.advance(ms / 1000)
    },
    setVisibility(state: DocumentVisibilityState) {
      page.visibilityState = state
      emit('visibilitychange')
    },
  }
}
