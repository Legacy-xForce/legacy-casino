/** What a game that everyone watches sends through the live connection (`live/hub.ts`). */
export interface Broadcast {
  /** To everyone watching a room. */
  publish(room: string, event: string, payload: unknown): void
  /** To one member's connections only. */
  tell(userId: string, event: string, payload: unknown): void
}
