/**
 * Landing maths for the 54-segment wheels. Angles are degrees of clockwise wheel
 * rotation, with the pointer fixed at the top; at angle 0 segment 0 starts there.
 *
 *   resting angle  θ ≡ -(k + 0.5 + j) · s  (mod 360),  s = 360 / 54
 *
 * for winning segment k and jitter j in [-0.35, 0.35] seeded from the round id.
 * The angle is a pure function of elapsed time, so any client can seek.
 */
import { createSeededRng } from '../rng'
import { SEGMENT_COUNT } from './config'

export const SEGMENT_DEG = 360 / SEGMENT_COUNT
export const MAX_JITTER = 0.35

export interface WheelSpin {
  fromAngle: number
  /** Final angle; whole extra turns beyond `fromAngle` are included. */
  toAngle: number
  durationMs: number
}

export function mod(value: number, n: number): number {
  return ((value % n) + n) % n
}

/** Cosmetic position inside the winning segment, identical on every client. */
export function jitterFor(seed: string): number {
  return (createSeededRng(`${seed}:jitter`).next() * 2 - 1) * MAX_JITTER
}

/** Resting angle in [0, 360) that puts `segment` under the pointer. */
export function landingAngle(segment: number, jitter = 0): number {
  return mod(-(segment + 0.5 + jitter) * SEGMENT_DEG, 360)
}

/** Segment under the top pointer at a given wheel angle. */
export function segmentAtAngle(angle: number): number {
  return Math.floor(mod(-angle, 360) / SEGMENT_DEG) % SEGMENT_COUNT
}

/** Segment under a flapper sitting `offsetSegments` clockwise from the top. */
export function segmentAtFlapper(angle: number, offsetSegments: number): number {
  return mod(segmentAtAngle(angle) + offsetSegments, SEGMENT_COUNT)
}

/** A spin from the current resting angle onto `segment`, after 5 to 7 whole turns. */
export function planSpin(fromAngle: number, segment: number, seed: string, durationMs: number): WheelSpin {
  const turns = 5 + createSeededRng(`${seed}:turns`).int(3)
  const rest = landingAngle(segment, jitterFor(seed))
  return { fromAngle, toAngle: fromAngle + turns * 360 + mod(rest - fromAngle, 360), durationMs }
}

const RAMP = 0.08
const DECAY = 3.2
const PEAK = 1 / (RAMP / 2 + (1 - RAMP) / (DECAY + 1))

/**
 * Progress 0..1 for time 0..1: a short wind-up, then a long deceleration. Speed is
 * continuous, never negative, and zero at both ends.
 */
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

/** Pegs sit on segment borders. A change in this number is one flapper tick. */
export function pegsPassed(angle: number): number {
  return Math.floor(angle / SEGMENT_DEG)
}
