/** The casino's row for a Legacy account, created on its first request and kept in step with the token. */
import type { Principal } from './auth/verify.ts'
import { UserRole, type Db, type User } from './db.ts'

export const pictureUrl = (issuer: string, sub: string) => `${issuer}/auth/profile-picture/${encodeURIComponent(sub)}`

export async function syncUser(db: Db, issuer: string, who: Principal): Promise<User> {
  const profile = {
    username: who.username,
    displayName: who.displayName,
    avatarUrl: pictureUrl(issuer, who.sub),
    role: who.isAdmin ? UserRole.ADMIN : UserRole.USER,
  }
  const known = await db.user.findUnique({ where: { oidcSub: who.sub } })
  if (known && (Object.keys(profile) as (keyof typeof profile)[]).every((key) => known[key] === profile[key])) return known
  return db.user.upsert({ where: { oidcSub: who.sub }, create: { oidcSub: who.sub, ...profile }, update: profile })
}
