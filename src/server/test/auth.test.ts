import { generateKeyPair, SignJWT, UnsecuredJWT } from 'jose'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createVerifier, remoteKeys } from '../src/auth/verify.ts'
import { ISSUER, testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()
const { call, claim } = testApp(db)

beforeEach(() => wipe(db))
afterAll(() => db.$disconnect())

describe('access tokens', () => {
  it('lets a member in and creates their row once', async () => {
    const bearer = await token('ada')
    const me = await call('/api/v1/me', bearer)
    expect(me.status).toBe(200)
    expect(me.body).toMatchObject({
      id: 'sub-ada',
      username: 'ada',
      displayName: 'ADA',
      avatarUrl: `${ISSUER}/auth/profile-picture/sub-ada`,
      isAdmin: false,
      balance: 0,
    })
    await call('/api/v1/me', bearer)
    expect(await db.user.count()).toBe(1)
  })

  it('follows a changed name and role', async () => {
    await call('/api/v1/me', await token('ada'))
    const me = await call('/api/v1/me', await token('ada', { claims: { display_name: 'Countess', role: 'admin' } }))
    expect(me.body).toMatchObject({ displayName: 'Countess', isAdmin: true })
    expect(await db.user.count()).toBe(1)
  })

  const rejected: [string, () => Promise<string>][] = [
    ['another app', () => token('ada', { audience: 'calendar' })],
    ['an ID token', () => token('ada', { audience: 'casino-spa', typ: 'JWT' })],
    ['a legacy password token, which has no scope and is not at+jwt', () => token('ada', { typ: 'JWT', claims: { scope: undefined } })],
    ['no scope claim', () => token('ada', { claims: { scope: undefined } })],
    ['another issuer', () => token('ada', { issuer: 'https://evil.test' })],
    ['an expired token', () => token('ada', { expires: Math.floor(Date.now() / 1000) - 60 })],
    ['a key the issuer does not publish', async () => token('ada', { key: (await generateKeyPair('ES256')).privateKey })],
    [
      'a shared-secret signature',
      () =>
        new SignJWT({ username: 'ada', scope: 'casino.read' })
          .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt', kid: 'test' })
          .setSubject('sub-ada')
          .setIssuer(ISSUER)
          .setAudience('casino')
          .setExpirationTime('5m')
          .sign(new TextEncoder().encode('x'.repeat(32))),
    ],
    ['an unsigned token', async () => new UnsecuredJWT({ username: 'ada', scope: 'casino.read' }).setSubject('sub-ada').encode()],
    ['nonsense', async () => 'not.a.token'],
  ]

  it.each(rejected)('rejects %s', async (_name, make) => {
    const answer = await call('/api/v1/me', await make())
    expect(answer.status).toBe(401)
    expect(answer.headers.get('www-authenticate')).toBe('Bearer')
    expect(await db.user.count()).toBe(0)
  })

  it('requires a token', async () => {
    expect((await call('/api/v1/me')).status).toBe(401)
    expect((await call('/api/v1/leaderboard')).status).toBe(401)
  })

  it('needs casino.write to change anything', async () => {
    const readOnly = await token('ada', { claims: { scope: 'openid casino.read' } })
    expect((await call('/api/v1/me', readOnly)).status).toBe(200)
    expect((await claim('daily', readOnly)).status).toBe(403)
    expect((await claim('bailout', readOnly)).status).toBe(403)
    expect(await db.ledgerTransaction.count()).toBe(0)
  })

  it('turns away a deactivated member', async () => {
    const bearer = await token('ada')
    await call('/api/v1/me', bearer)
    await db.user.updateMany({ data: { active: false } })
    expect((await claim('daily', bearer)).status).toBe(403)
  })

  it('blames itself, not the caller, when the keys cannot be fetched', async () => {
    const offline = createVerifier(ISSUER, remoteKeys('http://127.0.0.1:1'))
    await expect(offline(await token('ada'))).rejects.toMatchObject({ code: 'auth_unavailable', status: 503 })
  })
})
