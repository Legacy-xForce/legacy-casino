/**
 * Landing maths for the 38-pocket roulette wheel, in the same shape as
 * `shared/crazytime/wheel.ts` so presenters can seek by elapsed time.
 *
 * Angles are degrees clockwise around the wheel, pointer fixed at the top; at
 * angle 0 pocket 0 (WHEEL_ORDER[0]) sits under the pointer. Cosmetic jitter is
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

/**
 * Where on the rim the ball comes to rest, in clockwise degrees from the top.
 * The wheel still lands on the decided pocket (`wheelAngle`); presenters rotate
 * the whole wheel by this seeded amount so the ball lands in different places.
 * Every client reproduces it from the round id.
 */
export function pointerFor(seed: string | null | undefined): number {
  if (!seed) return 0
  const rng = createSeededRng(`${seed}:roulette:pointer`)
  const pocket = rng.int(SEGMENT_COUNT)
  // Land near the centre of a pocket, never on the fret between two numbers.
  const jitter = (rng.next() * 2 - 1) * 0.08
  return (pocket + 0.5 + jitter) * SEGMENT_DEG
}

/**
 * Bounce off a fret: a sharp kick at the divider, a small rebound, then rest.
 * Damped oscillation rather than a flat decay, so the hop reads as a real
 * collision. Pure and seekable; presenters fade it out as the ball settles.
 */
/**
 * Exact world angle of the winning pocket's centre for a round. The rotor lands
 * with `jitterFor(seed)` offset from the centre, so the resting ball must be
 * shifted by the same amount — otherwise it can come to rest on a fret.
 */
export function restingBallAngle(seed: string | null | undefined): number {
  if (!seed) return 0
  return mod(pointerFor(seed) - jitterFor(seed) * SEGMENT_DEG, 360)
}

export function fretPhase(degrees: number): number {
  return mod(degrees, SEGMENT_DEG) / SEGMENT_DEG
}

export function fretBounce(degrees: number): number {
  const phase = fretPhase(degrees)
  // Distance to the nearest fret: 0 on the divider, 1 at the pocket centre.
  // Using both sides keeps the pulse continuous as the ball crosses — no snap.
  const distance = Math.min(phase, 1 - phase) * 2
  return Math.exp(-distance * 3.6) * (0.5 + 0.5 * Math.cos(distance * Math.PI * 2))
}

/**
 * Tangential deflection after a fret collision, in degrees. The ball is knocked
 * backwards, then rolls forward again — continuous across the divider and zero
 * at rest, so alignment with the winning pocket is preserved.
 */
export function fretDeflection(degrees: number): number {
  const phase = fretPhase(degrees)
  // A wall-like kick: pushed back hard just after the hit, a smaller forward
  // rebound, and zero again at the next fret (continuous, so no frame snap).
  return Math.sin(phase * Math.PI * 2) * Math.exp(-phase * 1.2) * 7
}

/** Resting angle in [0, 360) that puts `segment` under the pointer. */
export function landingAngle(segment: number, jitter = 0): number {
  return mod(-(segment + 0.5 + jitter) * SEGMENT_DEG, 360)
}

/** Segment under the top pointer at a given wheel angle. */
export function segmentAtAngle(angle: number): number {
  return Math.floor(mod(-angle, 360) / SEGMENT_DEG) % SEGMENT_COUNT
}

/** A spin from the resting angle onto `segment`, after 6 to 9 whole turns. */
export function planSpin(fromAngle: number, segment: number, seed: string, durationMs: number): WheelSpin {
  const turns = 6 + createSeededRng(`${seed}:roulette:turns`).int(4)
  const rest = landingAngle(segment, jitterFor(seed))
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
