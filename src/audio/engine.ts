/** Context lifetime, mute preference, and voice and rate limiting. */
import type { Sfx } from './index'
import { createMixer, type Mixer } from './mixer'
import { SOUNDS } from './sounds'
import { startVoice, type Voice } from './voice'

export const MUTE_STORAGE_KEY = 'legacy-casino:sfx-muted'
export const MUSIC_MUTE_STORAGE_KEY = 'legacy-casino:music-muted'
export const MAX_VOICES = 24

/** One-shots are accepted for this long while a resume request is still settling. */
const RESUME_GRACE_MS = 400
const LOOP_FADE_OUT = 0.22
const ONE_SHOT_FADE_OUT = 0.06
const STEAL_FADE_OUT = 0.025

/** Everything the engine needs from its host, so it can run without a browser. */
export interface AudioEnvironment {
  /** Null when Web Audio is unavailable. */
  createContext(): AudioContext | null
  storage(): Pick<Storage, 'getItem' | 'setItem'> | null
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null
  now(): number
}

export function browserEnvironment(): AudioEnvironment {
  return {
    createContext() {
      const scope = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }
      const Context = scope.AudioContext ?? scope.webkitAudioContext
      return Context ? new Context({ latencyHint: 'interactive' }) : null
    },
    // Merely reading `localStorage` can throw when site data is blocked.
    storage: () => (typeof window === 'undefined' ? null : window.localStorage),
    document: typeof document === 'undefined' ? null : document,
    now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
  }
}

export interface SfxEngine extends Sfx {
  /** Stop everything and close the context. */
  dispose(): void
  readonly activeVoices: number
}

/** Events every browser counts as user activation (touch `pointerdown` is not one). */
const GESTURES = ['pointerup', 'keydown'] as const

const noop = () => {}

export function createSfx(environment: AudioEnvironment): SfxEngine {
  let context: AudioContext | null = null
  let mixer: Mixer | null = null
  let muted = readFlag(MUTE_STORAGE_KEY)
  let musicMuted = readFlag(MUSIC_MUTE_STORAGE_KEY)
  let resumeRequestedAt = -Infinity
  let listening = false
  let warned = false
  /** Oldest first. */
  const voices: Voice[] = []
  const lastPlayed = new Map<string, number>()

  function readFlag(key: string): boolean {
    try {
      return environment.storage()?.getItem(key) === '1'
    } catch {
      return false
    }
  }

  function writeFlag(key: string, on: boolean) {
    try {
      environment.storage()?.setItem(key, on ? '1' : '0')
    } catch {
      // Preference just does not persist.
    }
  }

  function warn(error: unknown) {
    if (warned) return
    warned = true
    console.warn('[audio] sound unavailable', error)
  }

  const hidden = () => environment.document?.visibilityState === 'hidden'

  function resume() {
    if (!context || context.state === 'running' || context.state === 'closed') return
    resumeRequestedAt = environment.now()
    // Rejects, or stays pending, without a user gesture. The next one retries.
    context.resume().catch(noop)
  }

  function remove(voice: Voice) {
    const index = voices.indexOf(voice)
    if (index >= 0) voices.splice(index, 1)
  }

  function release(voice: Voice, fadeSeconds: number) {
    if (!voices.includes(voice)) return
    remove(voice)
    // A frozen clock would never finish the fade.
    if (context?.state === 'running') voice.stop(fadeSeconds)
    else voice.dispose()
  }

  function onVisibilityChange() {
    if (!context || context.state === 'closed') return
    if (hidden()) {
      for (const voice of voices.filter((v) => !v.loop)) {
        remove(voice)
        voice.dispose()
      }
      context.suspend().catch(noop)
    } else {
      resume()
    }
  }

  /** Recovers a context that the first unlock, or an interruption, left suspended. */
  function onGesture() {
    if (!hidden()) resume()
  }

  function unlock() {
    try {
      if (!context || context.state === 'closed') {
        voices.length = 0
        mixer = null
        context = environment.createContext()
        if (!context) return
        mixer = createMixer(context, muted)
        // iOS only opens the output once something is started inside a gesture.
        const silence = context.createBufferSource()
        silence.buffer = context.createBuffer(1, 1, context.sampleRate)
        silence.connect(context.destination)
        silence.start()
      }
      if (!listening && environment.document) {
        environment.document.addEventListener('visibilitychange', onVisibilityChange)
        for (const type of GESTURES) environment.document.addEventListener(type, onGesture, true)
        listening = true
      }
      if (!hidden()) resume()
    } catch (error) {
      warn(error)
    }
  }

  const play: Sfx['play'] = (name, options) => {
    const def = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : undefined
    if (!def || muted || !context || !mixer || context.state === 'closed') return noop
    if (def.music && musicMuted) return noop

    const now = environment.now()
    if (!def.loop) {
      // Queued one-shots would all fire together when the clock restarts.
      if (hidden()) return noop
      if (context.state !== 'running' && now - resumeRequestedAt > RESUME_GRACE_MS) {
        resume()
        return noop
      }
      if (now - (lastPlayed.get(name) ?? -Infinity) < def.minGapMs) return noop
    }

    // Finished voices normally remove themselves; sweep any whose event is late.
    for (const voice of voices.filter((v) => v.endsAt + 0.5 < context!.currentTime)) {
      remove(voice)
      voice.dispose()
    }

    const same = voices.filter((v) => v.name === name)
    while (same.length >= def.maxVoices) release(same.shift()!, def.loop ? LOOP_FADE_OUT : STEAL_FADE_OUT)
    while (voices.length >= MAX_VOICES) {
      const oldest = voices.find((v) => !v.loop)
      if (!oldest) break
      release(oldest, STEAL_FADE_OUT)
    }

    try {
      const voice = startVoice(mixer, name, options)
      voice.onEnded = () => remove(voice)
      voices.push(voice)
      lastPlayed.set(name, now)
      return () => release(voice, voice.loop ? LOOP_FADE_OUT : ONE_SHOT_FADE_OUT)
    } catch (error) {
      warn(error)
      return noop
    }
  }

  return {
    play,
    unlock,
    setMuted(next) {
      muted = next
      writeFlag(MUTE_STORAGE_KEY, next)
      try {
        mixer?.setMuted(next)
      } catch (error) {
        warn(error)
      }
    },
    get muted() {
      return muted
    },
    setMusicMuted(next) {
      musicMuted = next
      writeFlag(MUSIC_MUTE_STORAGE_KEY, next)
      if (next) for (const voice of voices.filter((v) => SOUNDS[v.name].music)) release(voice, LOOP_FADE_OUT)
    },
    get musicMuted() {
      return musicMuted
    },
    get activeVoices() {
      return voices.length
    },
    dispose() {
      for (const voice of voices.splice(0)) voice.dispose()
      if (listening) {
        environment.document?.removeEventListener('visibilitychange', onVisibilityChange)
        for (const type of GESTURES) environment.document?.removeEventListener(type, onGesture, true)
      }
      listening = false
      mixer?.dispose()
      mixer = null
      if (context && context.state !== 'closed') context.close().catch(noop)
      context = null
      lastPlayed.clear()
    },
  }
}
