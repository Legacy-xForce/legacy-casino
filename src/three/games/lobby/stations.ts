/**
 * Where each station stands in the hall, and how the camera frames it.
 * Pure data (no three) so the view can share the ids and order.
 */
export type StationId = 'slots' | 'blackjack' | 'crazy' | 'roulette' | 'poker'

/** Left to right in the hall; also the keyboard / swipe order. */
export const STATION_ORDER: readonly StationId[] = ['slots', 'blackjack', 'crazy', 'roulette', 'poker']

export interface StationLayout {
  id: StationId
  /** Floor position (x, z) and facing (radians about Y; 0 faces +Z, the room). */
  x: number
  z: number
  yaw: number
  /** Camera focus point, local to the station. */
  focus: [number, number, number]
  /** Name plate anchor, local. */
  plate: [number, number, number]
  /** Size to frame when the camera visits (width, height in metres). */
  frame: [number, number]
  /** Camera elevation when visiting (degrees above the focus). */
  elevation: number
}

export const STATIONS: Record<StationId, StationLayout> = {
  slots: { id: 'slots', x: -4.15, z: -2.35, yaw: 0.52, focus: [0, 1.55, 0], plate: [0, 3.2, 0.1], frame: [2.1, 2.9], elevation: 9 },
  blackjack: {
    id: 'blackjack',
    x: -2.0,
    z: 0.1,
    yaw: 0.3,
    focus: [0, 0.78, 0.15],
    plate: [0, 1.45, -0.3],
    frame: [2.3, 1.3],
    elevation: 34,
  },
  crazy: { id: 'crazy', x: 0.15, z: -3.05, yaw: 0, focus: [0, 1.95, 0], plate: [0, 3.75, 0.1], frame: [3.4, 3.8], elevation: 7 },
  // Front and centre, below the big wheel, so the card tables never hide it.
  roulette: { id: 'roulette', x: 0.35, z: 0.95, yaw: -0.06, focus: [0, 0.7, 0], plate: [0, 1.2, -0.35], frame: [2.4, 1.5], elevation: 38 },
  poker: { id: 'poker', x: 2.85, z: -0.45, yaw: -0.34, focus: [0, 0.76, 0], plate: [0, 1.45, -0.35], frame: [2.6, 1.5], elevation: 36 },
}
