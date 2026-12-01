/**
 * The ball's run, as a deterministic physics simulation instead of a scripted
 * curve. Angles are in the rotor's own frame, where the pockets and their metal
 * frets stand still: the ball circles the rim, slows, drops into the number ring
 * and rattles from fret to fret, losing energy on every wall it hits. The
 * presenter only adds the wheel angle, so the two never drift apart.
 *
 * Deterministic and seekable: the run is sampled at a fixed rate from the round
 * id, so a late joiner reproduces the identical frame. The starting speed is
 * solved for the round's pocket, which is why the ball always settles on the
 * decided number while its bounces stay a product of the simulation.
 *
 * Pure: no Vue, no three.
 */
import { createSeededRng } from '../rng'
import { SEGMENT_DEG } from './config'
import { jitterFor, mod, type WheelSpin } from './wheel'

/** Fixed physics step. Small enough that a fret is never skipped at rattle speed. */
const DT = 1 / 480
/** Frames handed to the presenters, in milliseconds. */
const SAMPLE_MS = 4

/** Height of the resting ball centre above the rotor face, metres. */
export const BALL_REST_Y = 0.022
/** Distance from the hub at rest, and while riding the rim. */
export const BALL_REST_R = 1.02
export const BALL_RIM_R = 1.08

/** The ball clears the frets above this height above its resting centre. */
const FRET_CLEAR = 0.008
/**
 * Faster than this (deg/s) the ball rides the rim above the frets. It is tuned
 * so the ball drops once the wheel itself has slowed: the rebound is then clear
 * of the rotor's own rotation and reads as a real bounce on the numbers.
 */
const RIDE_SPEED = 180
/** Ride height above the resting centre, metres. */
const RIDE_HEIGHT = 0.03
/** Gravity on the miniature wheel: a hop is short and crisp, so it reads. */
const GRAVITY = 22
/** Vertical bounce kept when the ball lands. */
const FLOOR_RESTITUTION = 0.4
/** Angular speed kept when the ball hits a fret. The rest is lost as a bounce. */
const FRET_RESTITUTION = 0.75
/** How much a fret impact can vary from hit to hit, seeded per round. */
const FRET_VARIANCE = 0.16
/** Upward speed added by a fret hit, at full impact. */
const HOP_SPEED = 2.2
/** Rolling friction while on the rim, and once it is rattling in the pockets. */
const RIM_DRAG = 0.55
const POCKET_DRAG = 1
const ROLL_FRICTION = 4
/** Below this the ball is at rest. */
const STOP_SPEED = 4

/** How far the last fraction of the run is eased onto the exact pocket centre. */
const SETTLE_MS = 320

export interface BallFrame {
  /** Angle in the rotor's frame, degrees clockwise from the top (unwrapped). */
  angle: number
  /** Height above the resting ball centre, metres (0 when seated). */
  y: number
  /** Distance from the hub, metres. */
  radius: number
  /** Angular speed, deg/s (magnitude). */
  speed: number
}

export interface BallRun {
  durationMs: number
  /** The pocket-centre angle the ball settles on, in the rotor's frame. */
  restAngle: number
  /** Fret strikes, so the presenter can click the ball at the right moments. */
  hits: readonly { atMs: number; strength: number }[]
  /** Highest point above the resting centre, metres. */
  peak: number
  /** Frame at `elapsedMs`, clamped to the run. */
  at(elapsedMs: number): BallFrame
}

interface Hit {
  atMs: number
  strength: number
}

interface Simulation {
  /** Angle at the end of the window (already frozen if the ball stopped). */
  finalAngle: number
  stopMs: number
  speed: number
  peak: number
  hits: Hit[]
  samples?: {
    angle: number[]
    y: number[]
    radius: number[]
    speed: number[]
  }
}

/** Shortest signed distance from `a` to `b`, in (-180, 180]. */
function signedDiff(a: number, b: number): number {
  return mod(a - b + 180, 360) - 180
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function smoothstep(value: number): number {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/**
 * Integrate one ball run for a given launch speed (deg/s, sign ignored). When
 * `keep` is set it also records the frames the presenters will read.
 */
function simulate(seed: string, startAngle: number, launchSpeed: number, durationMs: number, keep: boolean): Simulation {
  const duration = durationMs / 1000
  const frames = keep ? Math.floor(durationMs / SAMPLE_MS) + 1 : 0
  const samples = keep ? { angle: [] as number[], y: [] as number[], radius: [] as number[], speed: [] as number[] } : undefined
  /** One draw per actual collision: every wheel's frets are slightly different. */
  const fretRng = createSeededRng(`${seed}:roulette:fret`)

  let angle = startAngle
  let speed = -launchSpeed
  let y = RIDE_HEIGHT
  let vy = 0
  let riding = true
  let stopped = false
  let stopMs = durationMs
  let peak = y
  const hits: Hit[] = []
  let nextFrame = 0

  const steps = Math.ceil(duration / DT)
  for (let step = 0; step <= steps; step += 1) {
    const t = step * DT
    const tMs = t * 1000
    const magnitude = Math.abs(speed)

    // Sample the coarse frames the presenters read.
    while (samples && nextFrame < frames && nextFrame * SAMPLE_MS <= tMs) {
      const k = magnitude
      samples.angle.push(angle)
      samples.y.push(y)
      samples.radius.push(BALL_REST_R + (BALL_RIM_R - BALL_REST_R) * clamp01(k / RIDE_SPEED))
      samples.speed.push(k)
      nextFrame += 1
    }

    if (stopped) continue

    // Rolling friction: a constant term plus drag proportional to speed.
    if (magnitude > 0) {
      const drag = riding ? RIM_DRAG : POCKET_DRAG
      const next = magnitude - (ROLL_FRICTION + drag * magnitude) * DT
      speed = next <= STOP_SPEED ? 0 : Math.sign(speed) * next
    }

    // Vertical: ride the rim until the ball slows, then fall into the ring.
    if (riding && Math.abs(speed) <= RIDE_SPEED) {
      riding = false
      vy = 0
    }
    if (riding) {
      y = RIDE_HEIGHT
      vy = 0
    } else {
      vy -= GRAVITY * DT
      y += vy * DT
      if (y <= 0) {
        y = 0
        vy = Math.abs(vy) > 0.22 ? -vy * FLOOR_RESTITUTION : 0
      }
    }
    if (y > peak) peak = y

    // Angular step, then a wall if a fret is crossed while the ball is low.
    const previous = angle
    angle += speed * DT
    const before = Math.floor(previous / SEGMENT_DEG)
    const after = Math.floor(angle / SEGMENT_DEG)
    if (!riding && y < FRET_CLEAR && before !== after && speed !== 0) {
      const fret = speed < 0 ? before : after
      const wall = fret * SEGMENT_DEG
      const impact = Math.abs(speed)
      // Frets are not identical: a slightly square blow rebounds hard, a
      // glancing one barely turns the ball. Seeded per hit, so the run stays
      // reproducible while each round rattles differently.
      const wobble = fretRng.next() * 2 - 1
      const restitution = Math.min(1, FRET_RESTITUTION + wobble * FRET_VARIANCE)
      const hop = HOP_SPEED * clamp01(impact / RIDE_SPEED) * (1 + 0.2 * wobble)
      // Reflect back into the pocket it came from, a hair off the wall.
      angle = wall + (speed < 0 ? 0.02 : -0.02)
      speed = -speed * restitution
      if (hop > vy) {
        vy = hop
        y = Math.max(y, 0.002)
      }
      hits.push({ atMs: tMs, strength: clamp01(impact / RIDE_SPEED) })
    }

    if (Math.abs(speed) === 0 && !riding && y === 0) {
      stopped = true
      stopMs = tMs
    }
  }

  return { finalAngle: angle, stopMs, speed: Math.abs(speed), peak, hits, samples }
}

function score(sim: Simulation, target: number): number {
  // Pocket error first; a small penalty keeps the ball moving longer when two
  // launch speeds land on the same number.
  const error = Math.abs(signedDiff(sim.finalAngle, target))
  const early = Math.max(0, 0.68 - sim.stopMs / 1000) * 2
  return error + early
}

/**
 * Build the run for one spin. The launch speed is searched over a seeded window
 * so the ball settles on the pocket the wheel is about to stop on, while the
 * bounce path stays a genuine product of the collisions.
 */
export function buildBallRun(seed: string, spin: WheelSpin): BallRun {
  // The wheel stops with the winning pocket's centre `jitter` off the top; the
  // ball must ride that offset out and settle in the middle of the pocket, not
  // against the fret the jitter would otherwise leave it on.
  const jitter = jitterFor(seed) * SEGMENT_DEG
  const target = mod(-spin.toAngle - jitter, 360)
  const start = mod(-spin.fromAngle - jitter, 360)
  const base = 2050 + createSeededRng(`${seed}:roulette:ball`).next() * 550

  let best: { sim: Simulation; speed: number; score: number } | null = null
  let lo = base * 0.78
  let hi = base * 1.22
  // Coarse sweep, then two refinements around the winner. The final pocket
  // changes fast with launch speed, so a narrow zoom finds a near-exact match.
  for (let pass = 0; pass < 3; pass += 1) {
    const steps = pass === 0 ? 56 : 32
    const step = (hi - lo) / (steps - 1)
    for (let i = 0; i < steps; i += 1) {
      const launch = lo + step * i
      const sim = simulate(seed, start, launch, spin.durationMs, false)
      const value = score(sim, target)
      if (!best || value < best.score) best = { sim, speed: launch, score: value }
    }
    const winnerSoFar = best!
    lo = winnerSoFar.speed - step
    hi = winnerSoFar.speed + step
  }

  const winner = best!.sim
  const solved = simulate(seed, start, best!.speed, spin.durationMs, true).samples!

  // Where the run ends, expressed as the angle congruent to the target.
  const restAngle = winner.finalAngle + signedDiff(target, winner.finalAngle)
  const frames = solved.angle.length
  const durationMs = spin.durationMs

  function frameAt(index: number): BallFrame {
    const raw = solved!
    const angle = raw.angle[index] ?? restAngle
    return {
      angle,
      y: raw.y[index] ?? 0,
      radius: raw.radius[index] ?? BALL_REST_R,
      speed: raw.speed[index] ?? 0,
    }
  }

  return {
    durationMs,
    restAngle: mod(restAngle, 360),
    hits: winner.hits,
    peak: winner.peak,
    at(elapsedMs: number): BallFrame {
      const t = Math.max(0, Math.min(durationMs, elapsedMs))
      // Ease the last fraction onto the exact centre, so a rounding-level
      // mismatch can never leave the ball touching a fret.
      const settle = smoothstep((t - (durationMs - SETTLE_MS)) / SETTLE_MS)
      if (settle >= 1 || frames < 2) {
        return { angle: restAngle, y: 0, radius: BALL_REST_R, speed: 0 }
      }
      const position = Math.min(frames - 1, t / SAMPLE_MS)
      const index = Math.floor(position)
      const frac = position - index
      const a = frameAt(index)
      const b = frameAt(Math.min(frames - 1, index + 1))
      const lerp = (x: number, y: number) => x + (y - x) * frac
      const angle = lerp(a.angle, b.angle)
      return {
        angle: angle + (restAngle - angle) * settle,
        y: lerp(a.y, b.y) * (1 - settle),
        radius: lerp(a.radius, b.radius) + (BALL_REST_R - lerp(a.radius, b.radius)) * settle,
        speed: lerp(a.speed, b.speed) * (1 - settle),
      }
    },
  }
}
