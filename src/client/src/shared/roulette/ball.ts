/**
 * The ball's run, as a deterministic physics simulation instead of a scripted
 * curve. Angles are in the rotor's own frame, where the pockets and their metal
 * frets stand still: the ball circles the rim, slows, drops into the number ring
 * and rattles from fret to fret, losing energy on every wall it hits. The
 * presenter only adds the wheel angle, so the two never drift apart.
 *
 * Deterministic and seekable: the run is sampled at a fixed rate from the round
 * id, so a late joiner reproduces the identical frame. Once slow, the ball is
 * held by the dip of its pocket and comes to rest in the middle of it. The frets
 * repeat every pocket, so the finished run is then turned by whole pockets onto
 * the decided number: nothing about the bounces changes, and nothing is nudged
 * into place at the end.
 *
 * Pure: no Vue, no three.
 */
import { createSeededRng } from '../rng'
import { SEGMENT_DEG } from './config'
import { mod, restingBallAngle, type WheelSpin } from './wheel'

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
const FRET_VARIANCE = 0.22
/** Upward speed added by a fret hit, at full impact. */
const HOP_SPEED = 2.6
/** Rolling friction while on the rim, and once it is rattling in the pockets. */
const RIM_DRAG = 0.55
const POCKET_DRAG = 1
const ROLL_FRICTION = 4
/** Slower than this (deg/s), on the floor, the ball can no longer leave its pocket. */
const CAPTURE_SPEED = 20
/** The pocket's dip as a damped spring: stiffness (1/s^2) and damping (1/s). */
const CUP_STIFFNESS = 260
const CUP_DAMPING = 24
/** Closer than this to the centre and slower than this, the ball is at rest. */
const REST_DEG = 0.02
const REST_SPEED = 0.5
/** The ball must be at rest this long before the wheel stops. */
const STILL_MS = 100
/** Launch speeds tried before giving up on a run that settles in time. */
const ATTEMPTS = 12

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
  /** Angle at the end of the window (a pocket centre if the ball stopped). */
  finalAngle: number
  /** When the ball came to rest; `Infinity` if it was still moving. */
  stopMs: number
  peak: number
  hits: Hit[]
  samples: {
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

/**
 * Integrate one ball run for a given launch speed (deg/s, sign ignored),
 * recording the frames the presenters will read.
 */
function simulate(seed: string, startAngle: number, launchSpeed: number, durationMs: number): Simulation {
  const duration = durationMs / 1000
  const frames = Math.floor(durationMs / SAMPLE_MS) + 1
  const samples = { angle: [] as number[], y: [] as number[], radius: [] as number[], speed: [] as number[] }
  /** One draw per actual collision: every wheel's frets are slightly different. */
  const fretRng = createSeededRng(`${seed}:roulette:fret`)

  let angle = startAngle
  let speed = -launchSpeed
  let y = RIDE_HEIGHT
  let vy = 0
  let riding = true
  /** Centre of the pocket holding the ball, once it is too slow to leave it. */
  let cup: number | null = null
  let stopMs = Infinity
  let peak = y
  const hits: Hit[] = []
  let nextFrame = 0

  const steps = Math.ceil(duration / DT)
  for (let step = 0; step <= steps; step += 1) {
    const t = step * DT
    const tMs = t * 1000
    const magnitude = Math.abs(speed)

    // Sample the coarse frames the presenters read.
    while (nextFrame < frames && nextFrame * SAMPLE_MS <= tMs) {
      const k = magnitude
      samples.angle.push(angle)
      samples.y.push(y)
      samples.radius.push(BALL_REST_R + (BALL_RIM_R - BALL_REST_R) * clamp01(k / RIDE_SPEED))
      samples.speed.push(k)
      nextFrame += 1
    }

    if (stopMs !== Infinity) continue

    // Rolling friction: a constant term plus drag proportional to speed.
    if (cup !== null) {
      speed += (CUP_STIFFNESS * (cup - angle) - CUP_DAMPING * speed) * DT
    } else if (magnitude > 0) {
      const drag = riding ? RIM_DRAG : POCKET_DRAG
      speed = Math.sign(speed) * Math.max(0, magnitude - (ROLL_FRICTION + drag * magnitude) * DT)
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

    if (cup === null && !riding && y === 0 && Math.abs(speed) <= CAPTURE_SPEED) {
      cup = (Math.floor(angle / SEGMENT_DEG) + 0.5) * SEGMENT_DEG
    }
    if (cup !== null && y === 0 && Math.abs(cup - angle) < REST_DEG && Math.abs(speed) < REST_SPEED) {
      angle = cup
      speed = 0
      stopMs = tMs
    }
  }

  return { finalAngle: angle, stopMs, peak, hits, samples }
}

/**
 * Build the run for one spin: launch at a seeded speed, let the physics play out,
 * then turn the whole run by the number of pockets between where it stopped and
 * the decided one.
 */
export function buildBallRun(seed: string, spin: WheelSpin): BallRun {
  // Rotor-frame angles: where the ball must end up (the middle of the winning
  // pocket once the wheel has stopped) and roughly where it is launched from.
  const rest = restingBallAngle(seed)
  const target = mod(rest - spin.toAngle, 360)
  const start = mod(rest - spin.fromAngle, 360)
  const rng = createSeededRng(`${seed}:roulette:ball`)
  const durationMs = spin.durationMs

  // A rare long rattle is still moving when the wheel stops: throw again.
  let sim!: Simulation
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    sim = simulate(seed, start, 2050 + rng.next() * 550, durationMs)
    if (sim.stopMs <= durationMs - STILL_MS) break
  }

  // Both angles are pocket centres, so the turn is a whole number of pockets and
  // every fret strike happens exactly as simulated.
  const turn = Math.round(signedDiff(target, sim.finalAngle) / SEGMENT_DEG) * SEGMENT_DEG
  const restAngle = sim.finalAngle + turn
  const samples = sim.samples
  const frames = samples.angle.length
  const settled: BallFrame = { angle: restAngle, y: 0, radius: BALL_REST_R, speed: 0 }

  function frameAt(index: number): BallFrame {
    return {
      angle: samples.angle[index]! + turn,
      y: samples.y[index]!,
      radius: samples.radius[index]!,
      speed: samples.speed[index]!,
    }
  }

  return {
    durationMs,
    restAngle: mod(restAngle, 360),
    hits: sim.hits,
    peak: sim.peak,
    at(elapsedMs: number): BallFrame {
      const t = Math.max(0, Math.min(durationMs, elapsedMs))
      if (t >= sim.stopMs || t >= durationMs) return { ...settled }
      const position = Math.min(frames - 1, t / SAMPLE_MS)
      const index = Math.floor(position)
      const frac = position - index
      const a = frameAt(index)
      const b = frameAt(Math.min(frames - 1, index + 1))
      const lerp = (x: number, y: number) => x + (y - x) * frac
      return {
        angle: lerp(a.angle, b.angle),
        y: lerp(a.y, b.y),
        radius: lerp(a.radius, b.radius),
        speed: lerp(a.speed, b.speed),
      }
    },
  }
}
