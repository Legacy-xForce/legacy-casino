/**
 * Landing maths for the 38-pocket roulette wheel, in the same shape as
 * `shared/crazytime/wheel.ts` so presenters can seek by elapsed time.
 *
 * Angles are degrees clockwise around the wheel; at angle 0 pocket 0
 * (WHEEL_ORDER[0]) starts at the top. Cosmetic jitter is
 * seeded from the round id: every client renders the same rest position.
 */
import { createSeededRng } from '../rng'
import { SEGMENT_COUNT, SEGMENT_DEG } from './config'

/** Kept small so the resting ball never sits on a divider. */
export const MAX_JITTER = 0.18

export interface WheelSpin {
  fromAngle: number
  /** Final angle, including whole extra turns. */
  toAngle: number
  durationMs: number
}

export function mod(value: number, n: number): number {
  return ((value % n) + n) % n
}

export function jitterFor(seed: string): number {
  return (createSeededRng(`${seed}:roulette:jitter`).next() * 2 - 1) * MAX_JITTER
}

/** Pockets either side of the top where the ball may stop (about 75 degrees). */
const POINTER_SPREAD = 8

/**
 * Where on the rim the winning pocket comes to rest, in clockwise degrees from
 * the top. It is part of the spin itself (`planSpin`), so the wheel turns there
 * continuously. It stays in the upper part of the wheel, which the betting felt
 * never covers. Every client reproduces it from the round id.
 */
export function pointerFor(seed: string): number {
  const rng = createSeededRng(`${seed}:roulette:pointer`)
  // Whole pockets either side of the top, with a little play.
  const pocket = rng.int(POINTER_SPREAD * 2) - POINTER_SPREAD
  const jitter = (rng.next() * 2 - 1) * 0.08
  return mod((pocket + 0.5 + jitter) * SEGMENT_DEG, 360)
}

/**
 * World angle of the resting ball: the centre of the winning pocket once the
 * wheel has stopped. The wheel lands `jitterFor(seed)` off that spot, so the
 * ball is shifted to match and never sits on a fret. Before the first round the
 * wheel is at angle 0 and the ball sits in the first pocket.
 */
export function restingBallAngle(seed: string | null | undefined): number {
  if (!seed) return SEGMENT_DEG / 2
  return mod(pointerFor(seed) - jitterFor(seed) * SEGMENT_DEG, 360)
}

/** Resting angle in [0, 360) that puts `segment` under the pointer. */
export function landingAngle(segment: number, jitter = 0): number {
  return mod(-(segment + 0.5 + jitter) * SEGMENT_DEG, 360)
}

/** Segment under the top pointer at a given wheel angle. */
export function segmentAtAngle(angle: number): number {
  return Math.floor(mod(-angle, 360) / SEGMENT_DEG) % SEGMENT_COUNT
}

/**
 * A spin from the resting angle onto `segment`, after 6 to 9 whole turns. The
 * pocket stops under the ball at `pointerFor(seed)`, not always at the top.
 */
export function planSpin(fromAngle: number, segment: number, seed: string, durationMs: number): WheelSpin {
  const turns = 6 + createSeededRng(`${seed}:roulette:turns`).int(4)
  const rest = landingAngle(segment, jitterFor(seed)) + pointerFor(seed)
  return { fromAngle, toAngle: fromAngle + turns * 360 + mod(rest - fromAngle, 360), durationMs }
}

const RAMP = 0.1
const DECAY = 3.4
const PEAK = 1 / (RAMP / 2 + (1 - RAMP) / (DECAY + 1))

/** Progress 0..1 for time 0..1: brief wind-up, long deceleration, zero at both ends. */
export function spinProgress(u: number): number {
  if (u <= 0) return 0
  if (u >= 1) return 1
  if (u < RAMP) return (PEAK * u * u) / (2 * RAMP)
  const remaining = (1 - u) / (1 - RAMP)
  return 1 - ((PEAK * (1 - RAMP)) / (DECAY + 1)) * remaining ** (DECAY + 1)
}

/** Wheel angle `elapsedMs` after the spin started; clamps to the ends. */
export function wheelAngle(spin: WheelSpin, elapsedMs: number): number {
  if (elapsedMs >= spin.durationMs) return spin.toAngle
  return spin.fromAngle + (spin.toAngle - spin.fromAngle) * spinProgress(elapsedMs / spin.durationMs)
}
