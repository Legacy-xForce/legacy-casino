import { describe, expect, it } from 'vitest'
import { SEGMENT_DEG } from './config'
import { planSpin, mod, restingBallAngle } from './wheel'
import { buildBallRun } from './ball'

/** Signed distance between two angles, in (-180, 180]. */
function delta(a: number, b: number): number {
  return mod(a - b + 180, 360) - 180
}

function run(seed: string, segment: number, from = 0, durationMs = 6500) {
  const spin = planSpin(from, segment, seed, durationMs)
  return { spin, ball: buildBallRun(seed, spin) }
}

/** Direction runs of the ball's rotor-frame angle, in degrees. */
function directionRuns(ball: ReturnType<typeof buildBallRun>, fromMs: number, toMs: number, step = 4) {
  const runs: { dir: number; deg: number }[] = []
  let previous = ball.at(fromMs).angle
  let dir = 0
  let start = previous
  for (let t = fromMs + step; t <= toMs; t += step) {
    const angle = ball.at(t).angle
    const stepDeg = angle - previous
    previous = angle
    if (Math.abs(stepDeg) < 0.05) continue
    const sign = Math.sign(stepDeg)
    if (dir === 0) {
      dir = sign
      start = angle
    } else if (sign !== dir) {
      runs.push({ dir, deg: angle - start })
      dir = sign
      start = angle
    }
  }
  return runs
}

describe('roulette ball physics', () => {
  it('is deterministic and seekable', () => {
    const spin = planSpin(12, 7, 'round-a', 6500)
    const first = buildBallRun('round-a', spin)
    const second = buildBallRun('round-a', spin)
    for (let t = 0; t <= 6500; t += 37) {
      expect(first.at(t)).toEqual(second.at(t))
    }
    expect(first.at(-500)).toEqual(first.at(0))
    expect(first.at(99999)).toEqual({
      angle: first.at(6500).angle,
      y: 0,
      radius: first.at(6500).radius,
      speed: 0,
    })
  })

  it('settles on the centre of the winning pocket for every round', () => {
    const rounds = [
      ['RU-D1-abc', 7, 12],
      ['RU-D2-def', 0, 100],
      ['RU-D3-ghi', 19, 250],
      ['RU-D4-jkl', 37, 40],
      ['RU-D5-mno', 25, 300],
      ['RU-D6-pqr', 11, 175],
    ] as const
    for (const [seed, segment, from] of rounds) {
      const { spin, ball } = run(seed, segment, from)
      const frame = ball.at(spin.durationMs)
      // Local angle lands on (segment + 0.5) segments: dead centre of the pocket.
      const phase = mod(frame.angle, SEGMENT_DEG) / SEGMENT_DEG
      expect(phase).toBeCloseTo(0.5, 4)
      expect(Math.floor(mod(frame.angle, 360) / SEGMENT_DEG)).toBe(segment)
      // Add the wheel's final turn: the presenter's rest angle must match, or
      // the ball would be drawn on a fret.
      const world = frame.angle + spin.toAngle
      expect(Math.abs(delta(world, restingBallAngle(seed)))).toBeLessThan(1e-6)
      expect(frame.speed).toBe(0)
      expect(frame.y).toBe(0)
    }
  })

  it('never leaves the ball on a divider', () => {
    for (const seed of ['RU-A', 'RU-B', 'RU-C', 'RU-D']) {
      const { spin, ball } = run(seed, 5)
      const frame = ball.at(spin.durationMs)
      const phase = mod(frame.angle, SEGMENT_DEG) / SEGMENT_DEG
      expect(phase).toBeCloseTo(0.5, 4)
    }
  })

  it('comes to rest by itself on the right pocket, before the wheel stops', () => {
    let from = 0
    for (let i = 0; i < 400; i += 1) {
      const segment = i % 38
      const { spin, ball } = run(`RU-rest-${i}`, segment, from)
      from = mod(spin.toAngle, 360)
      const end = ball.at(spin.durationMs)
      // Already still and seated a moment before the end: no last-second nudge.
      expect(ball.at(spin.durationMs - 100)).toEqual(end)
      expect(Math.floor(mod(end.angle, 360) / SEGMENT_DEG)).toBe(segment)
      // And it never jumps on the way there.
      let previous = ball.at(spin.durationMs - 1500).angle
      for (let ms = spin.durationMs - 1496; ms <= spin.durationMs; ms += 4) {
        const angle = ball.at(ms).angle
        expect(Math.abs(angle - previous)).toBeLessThan(0.8)
        previous = angle
      }
    }
  })

  it('bounces off frets and changes direction several times', () => {
    const { spin, ball } = run('RU-bounce', 7)
    expect(ball.hits.length).toBeGreaterThanOrEqual(3)
    expect(ball.peak).toBeGreaterThan(0.02)

    let previous = ball.at(0).angle
    let direction = 0
    let reversals = 0
    for (let t = 4; t <= spin.durationMs; t += 4) {
      const angle = ball.at(t).angle
      const step = angle - previous
      previous = angle
      if (Math.abs(step) < 0.15) continue
      const sign = Math.sign(step)
      if (direction !== 0 && sign !== direction) reversals += 1
      direction = sign
    }
    expect(reversals).toBeGreaterThanOrEqual(2)
  })

  it('rebounds backwards across the pockets after a fret hit', () => {
    // A real ball does not always carry on: a square hit on a fret sends it
    // back over the numbers. Every round must show at least one clear rebound,
    // and different rounds rattle differently.
    const seeds = ['RU-R1', 'RU-R2', 'RU-R3', 'RU-R4', 'RU-R5']
    const biggest: number[] = []
    for (const seed of seeds) {
      const { spin, ball } = run(seed, 9)
      const runs = directionRuns(ball, ball.hits[0]!.atMs, spin.durationMs)
      const backwards = runs.filter((r) => r.dir < 0)
      expect(backwards.length).toBeGreaterThanOrEqual(1)
      biggest.push(Math.max(...backwards.map((r) => -r.deg)))
    }
    // At least a pocket's worth of travel in the wrong direction.
    expect(Math.min(...biggest)).toBeGreaterThan(SEGMENT_DEG * 0.7)
    // The pattern is not identical every round (seeded, not scripted).
    expect(new Set(biggest.map((d) => d.toFixed(1))).size).toBeGreaterThan(1)
  })

  it('loses real speed on every fret it hits', () => {
    // The rattle has to read as slowing down, not as the ball snapping to a
    // stop: each wall takes a clear bite out of the angular speed.
    for (const seed of ['RU-S1', 'RU-S2', 'RU-S3']) {
      const { ball } = run(seed, 14)
      expect(ball.hits.length).toBeGreaterThanOrEqual(3)
      for (const hit of ball.hits) {
        const before = ball.at(hit.atMs - 8).speed
        const after = ball.at(hit.atMs + 8).speed
        if (before < 20) continue
        // A visible bite, but it never stops dead on the wall.
        expect(after).toBeLessThan(before * 0.95)
        expect(after).toBeGreaterThan(before * 0.4)
      }
    }
  })

  it('rides high while fast, then drops and hops low', () => {
    const { spin, ball } = run('RU-hop', 23)
    const start = ball.at(0)
    const end = ball.at(spin.durationMs)
    // On the rim the ball is lifted above the pocket floor; at rest it is seated.
    expect(start.y).toBeGreaterThan(0.02)
    expect(end.y).toBe(0)
    // It must be moving at the start and stopped at the end.
    expect(start.speed).toBeGreaterThan(500)
    expect(end.speed).toBe(0)
    // A fret strike lifts it again after the drop — a clear hop, not a twitch.
    const hit = ball.hits[0]!
    let highest = 0
    for (let t = hit.atMs; t < hit.atMs + 300; t += 4) highest = Math.max(highest, ball.at(t).y)
    expect(highest).toBeGreaterThan(0.06)
  })
})
