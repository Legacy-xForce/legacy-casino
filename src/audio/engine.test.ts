import { describe, expect, it, vi } from 'vitest'
import { createSfx, MAX_VOICES, MUSIC_MUTE_STORAGE_KEY, MUTE_STORAGE_KEY } from './engine'
import { sfx, type SfxName } from './index'
import { SOUNDS } from './sounds'
import { fakeEnvironment } from './testing/fakeAudio'

const names = Object.keys(SOUNDS) as SfxName[]
const loops: SfxName[] = ['slot-spin', 'slot-anticipation', 'wheel-spin', 'fiesta-loop']

function unlocked(stored?: Record<string, string>) {
  const fake = fakeEnvironment(stored)
  const engine = createSfx(fake.environment)
  engine.unlock()
  return { ...fake, fake, engine }
}

const oscillators = (fake: ReturnType<typeof unlocked>) =>
  fake.context.nodes.filter((n) => n.kind === 'oscillator' || n.kind === 'bufferSource')

describe('outside a browser', () => {
  it('is harmless to call', () => {
    expect(sfx.muted).toBe(false)
    sfx.unlock()
    for (const name of names) expect(() => sfx.play(name)()).not.toThrow()
    sfx.setMuted(true)
    expect(sfx.muted).toBe(true)
    sfx.setMuted(false)
  })

  it('survives storage and context failures', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const engine = createSfx({
      createContext: () => {
        throw new Error('blocked')
      },
      storage: () => {
        throw new Error('blocked')
      },
      document: null,
      now: () => 0,
    })
    expect(engine.muted).toBe(false)
    expect(() => {
      engine.unlock()
      engine.setMuted(true)
      engine.play('coin')()
    }).not.toThrow()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('unlock', () => {
  it('creates no context until asked, and only one', () => {
    const fake = fakeEnvironment()
    const engine = createSfx(fake.environment)
    engine.play('coin')()
    expect(fake.created).toBe(0)
    engine.unlock()
    engine.unlock()
    expect(fake.created).toBe(1)
    expect(fake.listenerCount).toBe(3)
    expect(fake.context.state).toBe('running')
  })

  it('retries on a later gesture if the first resume did not take', () => {
    const fake = fakeEnvironment()
    fake.context.allowResume = false
    const engine = createSfx(fake.environment)
    engine.unlock()
    expect(fake.context.state).toBe('suspended')
    fake.context.allowResume = true
    fake.emit('pointerup')
    expect(fake.context.state).toBe('running')
  })

  it('does not queue one-shots while the context stays suspended', () => {
    const fake = fakeEnvironment()
    fake.context.allowResume = false
    const engine = createSfx(fake.environment)
    engine.unlock()
    engine.play('coin')
    expect(engine.activeVoices).toBe(1)
    fake.tick(1000)
    engine.play('chip-place')
    expect(engine.activeVoices).toBe(1)
  })
})

describe('every sound', () => {
  it.each(names)('%s builds, ends or stops, and releases its nodes', (name) => {
    const { engine, context, tick } = unlocked()
    const before = context.nodes.length
    const stop = engine.play(name, { rate: 1.3, pan: -0.4, volume: 0.8 })
    expect(engine.activeVoices).toBe(1)
    const created = context.nodes.slice(before)
    expect(created.some((n) => n.startedAt !== null)).toBe(true)

    if (loops.includes(name)) {
      tick(30_000)
      expect(engine.activeVoices).toBe(1)
      stop()
      stop()
    }
    tick(10_000)
    expect(engine.activeVoices).toBe(0)
    expect(created.every((n) => n.disconnected)).toBe(true)
  })

  it('declares exactly the four long sounds as loops', () => {
    expect(names.filter((n) => SOUNDS[n].loop).sort()).toEqual([...loops].sort())
  })

  it('tolerates nonsense options', () => {
    const { engine } = unlocked()
    expect(() => engine.play('coin', { rate: NaN, volume: -4, pan: Infinity })).not.toThrow()
    expect(engine.activeVoices).toBe(1)
    expect(() => engine.play('nope' as SfxName)()).not.toThrow()
    expect(() => engine.play('toString' as SfxName)()).not.toThrow()
    expect(engine.activeVoices).toBe(1)
  })
})

describe('limits', () => {
  it('drops repeats inside the minimum gap', () => {
    const { engine, tick } = unlocked()
    engine.play('wheel-tick')
    tick(5)
    engine.play('wheel-tick')
    expect(engine.activeVoices).toBe(1)
    tick(SOUNDS['wheel-tick'].minGapMs)
    engine.play('wheel-tick')
    expect(engine.activeVoices).toBe(2)
  })

  it('caps copies of one sound', () => {
    const { engine, tick } = unlocked()
    for (let i = 0; i < 20; i++) {
      engine.play('coin')
      tick(SOUNDS.coin.minGapMs)
    }
    expect(engine.activeVoices).toBeLessThanOrEqual(SOUNDS.coin.maxVoices)
  })

  it('caps the total and never steals a loop', () => {
    const { engine } = unlocked()
    for (const name of loops) engine.play(name)
    for (const name of names.filter((n) => !loops.includes(n))) {
      engine.play(name)
    }
    for (const name of names.filter((n) => !loops.includes(n))) {
      engine.play(name)
      expect(engine.activeVoices).toBeLessThanOrEqual(MAX_VOICES)
    }
    // Replacing a loop leaves one instance, so the count does not grow.
    const count = engine.activeVoices
    engine.play('slot-spin')
    expect(engine.activeVoices).toBe(count)
  })

  it('fades a stopped loop before stopping its sources', () => {
    const fake = unlocked()
    const stop = fake.engine.play('slot-spin')
    fake.tick(500)
    stop()
    const sources = oscillators(fake).filter((n) => n.stoppedAt !== Infinity && n.onended)
    expect(sources.length).toBeGreaterThan(0)
    for (const source of sources) expect(source.stoppedAt).toBeGreaterThan(fake.context.currentTime + 0.1)
  })
})

describe('mute', () => {
  it('defaults to unmuted and persists the choice', () => {
    const { engine, stored, environment } = unlocked()
    expect(engine.muted).toBe(false)
    engine.setMuted(true)
    expect(stored[MUTE_STORAGE_KEY]).toBe('1')
    expect(createSfx(environment).muted).toBe(true)
    engine.setMuted(false)
    expect(createSfx(environment).muted).toBe(false)
  })

  it('plays nothing while muted', () => {
    const { engine } = unlocked({ [MUTE_STORAGE_KEY]: '1' })
    engine.play('coin')
    expect(engine.activeVoices).toBe(0)
  })
})

describe('hidden tab', () => {
  it('suspends, drops one-shots, keeps loops and resumes', () => {
    const { engine, context, setVisibility } = unlocked()
    engine.play('win-big')
    const stop = engine.play('wheel-spin')
    setVisibility('hidden')
    expect(context.state).toBe('suspended')
    expect(engine.activeVoices).toBe(1)
    engine.play('coin')
    expect(engine.activeVoices).toBe(1)
    setVisibility('visible')
    expect(context.state).toBe('running')
    stop()
    expect(engine.activeVoices).toBe(0)
  })

  it('cuts a loop at once when stopped while hidden', () => {
    const { engine, context, setVisibility } = unlocked()
    const before = context.nodes.length
    const stop = engine.play('slot-spin')
    setVisibility('hidden')
    stop()
    expect(context.nodes.slice(before).every((n) => n.disconnected)).toBe(true)
  })

  it('removes its listener on dispose', () => {
    const { engine, context, fake } = unlocked()
    engine.play('slot-spin')
    engine.dispose()
    expect(engine.activeVoices).toBe(0)
    expect(fake.listenerCount).toBe(0)
    expect(context.state).toBe('closed')
  })
})

describe('music switch', () => {
  it('stops the music and leaves effects and voices playing', () => {
    const { engine, stored, tick } = unlocked()
    engine.play('fiesta-loop')
    engine.play('wheel-spin')
    engine.setMusicMuted(true)
    expect(stored[MUSIC_MUTE_STORAGE_KEY]).toBe('1')
    expect(engine.muted).toBe(false)
    tick(1000)
    expect(engine.activeVoices).toBe(1)
    engine.play('fiesta-loop')
    expect(engine.activeVoices).toBe(1)
    engine.play('skull-burst')
    engine.play('voice-ole')
    expect(engine.activeVoices).toBe(3)
    engine.setMusicMuted(false)
    engine.play('fiesta-loop')
    expect(engine.activeVoices).toBe(4)
  })

  it('remembers the choice', () => {
    const { engine } = unlocked({ [MUSIC_MUTE_STORAGE_KEY]: '1' })
    expect(engine.musicMuted).toBe(true)
    engine.play('fiesta-loop')
    expect(engine.activeVoices).toBe(0)
  })
})
