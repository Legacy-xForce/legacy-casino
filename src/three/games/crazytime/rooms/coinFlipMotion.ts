/**
 * How the heavy coin flies. Pure, so tests can prove it always lands on the face
 * the round decided. The coin turns about its X axis: at rest, cos(turn) > 0
 * shows the red face to the camera, cos(turn) < 0 the blue one.
 */
import type { CoinColor } from '@/shared/crazytime/events'

export const TOSS_HEIGHT = 0.9
const TURNS = 5

export interface CoinPose {
  /** Metres above the cradle. */
  lift: number
  /** Radians about X. */
  turn: number
}

/** Total rotation of a toss that ends with `winner` facing the camera. */
export function finalTurn(winner: CoinColor): number {
  return TURNS * Math.PI * 2 + (winner === 'blue' ? Math.PI : 0)
}

export function faceToCamera(turn: number): CoinColor {
  return Math.cos(turn) > 0 ? 'red' : 'blue'
}

/**
 * `flight` 0→1 is the toss, `settle` 0→1 the heavy wobble after touchdown.
 * Both ends are exact: (1, 1) is the resting coin.
 */
export function coinPose(winner: CoinColor, flight: number, settle: number): CoinPose {
  const f = Math.min(1, Math.max(0, flight))
  const s = Math.min(1, Math.max(0, settle))
  // Spins fast off the thumb and a little slower into the catch.
  const turn = finalTurn(winner) * (1.4 * f - 0.4 * f * f)
  const wobble = f < 1 ? 0 : Math.sin(s * Math.PI * 3) * (1 - s)
  return { lift: 4 * TOSS_HEIGHT * f * (1 - f) + Math.abs(wobble) * 0.07, turn: turn + wobble * 0.26 }
}
