import { describe, expect, it } from 'vitest'
import { createStageChannel } from '@/shared/stage'
import { createDirector } from './director'
import type { GameScene } from './types'
import { wait } from './timeline'

function fakeScene(log: string[], playMs = 30) {
  const scene = {
    sync: (s: { n: number }) => log.push(`sync:${s.n}`),
    play: (e: string, o: { startOffsetMs: number; signal: AbortSignal }) => {
      log.push(`play:${e}@${o.startOffsetMs}`)
      return wait(playMs, o.signal)
    },
  }
  return scene as unknown as GameScene<{ n: number }, string>
}

describe('director', () => {
  it('syncs on attach, plays events in order, then syncs once the queue drains', async () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    let snapshot = { n: 0 }
    let awake = 0
    const director = createDirector({
      channel,
      scene: fakeScene(log),
      getSnapshot: () => snapshot,
      keepAwake: () => {
        awake += 1
        return () => (awake -= 1)
      },
      reducedMotion: () => false,
    })
    expect(log).toEqual(['sync:0'])
    snapshot = { n: 2 }
    const a = channel.play('a')
    const b = channel.play('b', { startOffsetMs: 500 })
    director.snapshotChanged() // arrives while busy: ignored until drained
    await Promise.all([a, b])
    expect(awake).toBe(0)
    await wait(5)
    expect(log).toEqual(['sync:0', 'play:a@0', 'play:b@500', 'sync:2'])
    director.dispose()
  })

  it('syncs idle snapshot changes immediately', () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    let snapshot = { n: 1 }
    const director = createDirector({
      channel,
      scene: fakeScene(log),
      getSnapshot: () => snapshot,
      keepAwake: () => () => {},
      reducedMotion: () => false,
    })
    snapshot = { n: 5 }
    director.snapshotChanged()
    expect(log).toEqual(['sync:1', 'sync:5'])
    director.dispose()
  })

  it('cross-fades to sync instead of playing with reduced motion', async () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    const director = createDirector({
      channel,
      scene: fakeScene(log),
      getSnapshot: () => ({ n: 9 }),
      keepAwake: () => () => {},
      reducedMotion: () => true,
      crossFade: async (swap) => {
        log.push('fade')
        swap()
      },
    })
    await channel.play('x')
    expect(log.slice(0, 3)).toEqual(['sync:9', 'fade', 'sync:9'])
    director.dispose()
  })

  it('skip aborts the running event and resolves the store promptly', async () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    const director = createDirector({
      channel,
      scene: fakeScene(log, 10_000),
      getSnapshot: () => ({ n: 3 }),
      keepAwake: () => () => {},
      reducedMotion: () => false,
    })
    const started = performance.now()
    const done = channel.play('long')
    await wait(10)
    channel.skip()
    await done
    expect(performance.now() - started).toBeLessThan(1000)
    await wait(5)
    expect(log.at(-1)).toBe('sync:3')
    director.dispose()
  })

  it('lets a scene that owns reduced motion play its events', async () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    const scene = Object.assign(fakeScene(log, 5), { ownsReducedMotion: true })
    let faded = 0
    const director = createDirector({
      channel,
      scene,
      getSnapshot: () => ({ n: 4 }),
      keepAwake: () => () => {},
      reducedMotion: () => true,
      crossFade: async () => void (faded += 1),
    })
    await channel.play('deal')
    expect(log).toContain('play:deal@0')
    expect(faded).toBe(0)
    director.dispose()
  })

  it('stops presenting after dispose', async () => {
    const log: string[] = []
    const channel = createStageChannel<string>()
    const director = createDirector({
      channel,
      scene: fakeScene(log),
      getSnapshot: () => ({ n: 0 }),
      keepAwake: () => () => {},
      reducedMotion: () => false,
    })
    director.dispose()
    await channel.play('after')
    expect(log).toEqual(['sync:0'])
  })
})
