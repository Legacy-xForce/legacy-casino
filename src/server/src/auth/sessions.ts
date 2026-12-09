/** Which Legacy Auth sessions have signed out. */
import type { Db } from '../db.ts'
import type { Logout } from './logout.ts'

export function createSessions(db: Db) {
  const listeners = new Set<(sid: string) => void>()
  return {
    async revoke({ sid, sub }: Logout) {
      // Retried logout calls land on the same row.
      await db.revokedSession.upsert({ where: { sid }, create: { sid, userSub: sub }, update: {} })
      for (const listener of listeners) listener(sid)
    },
    async isRevoked(sid: string) {
      return (await db.revokedSession.findUnique({ where: { sid }, select: { sid: true } })) !== null
    },
    /** For whatever is still connected on that session. Returns an unsubscribe function. */
    onRevoked(listener: (sid: string) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type Sessions = ReturnType<typeof createSessions>
