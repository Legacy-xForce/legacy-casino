/**
 * A 3D bonus room. While one is on stage it takes the wheel's place. It only
 * presents: the scene feeds it the round's events and snapshots. Whatever moves
 * is tweened state applied in `update`, so timelines can seek into it.
 */
import type { Group, Vector3 } from 'three'
import type { CrazyEvent, CrazySnapshot } from '@/shared/crazytime/events'
import type { Timeline } from '@/three/core'

export interface BonusRoom {
  group: Group
  /** Hold the camera perfectly still and level (DOM controls are laid over the room). */
  steady?: boolean
  /** Curtain-up state, before any result is known. Called while the door is still closed. */
  enter(tl: Timeline, at: number, roundId: string): void
  /** Add this room's own event to the timeline. Other events are ignored. */
  play(tl: Timeline, event: CrazyEvent): void
  /** Rest exactly where the snapshot says. */
  sync(snapshot: CrazySnapshot): void
  setPortrait(portrait: boolean): void
  /** What the camera must fit, centred on x = 0. */
  bounds(portrait: boolean): { width: number; bottom: number; top: number }
  /** World points the DOM follows while the room is on stage. */
  anchors?(): { id: string; position: Vector3 }[]
  /** `elapsed` is 0 under reduced motion: idle lights then hold still. */
  update(dt: number, elapsed: number): void
}
