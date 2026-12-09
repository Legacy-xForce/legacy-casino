import { generateKeyPair } from 'jose'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TICKET_TTL_MS } from '../src/auth/tickets.ts'
import { LOGOUT_EVENTS, logoutToken, testApp, testDb, token, wipe, type TokenOptions } from './helpers.ts'

const db = testDb()
const { app, call, claim, clock, sessions, tickets } = testApp(db)

beforeEach(() => wipe(db))
afterAll(() => db.$disconnect())

const signedIn = (name: string, sid: string) => token(name, { claims: { sid } })

const logout = (logoutTokenValue: string) =>
  app.request('/auth/backchannel-logout', { method: 'POST', body: new URLSearchParams({ logout_token: logoutTokenValue }) })

const askTicket = (bearer: string) => call('/api/v1/streams/ticket', bearer, { method: 'POST' })

describe('back-channel logout', () => {
  it("refuses the session's unexpired tokens from then on, and no other session's", async () => {
    const here = await signedIn('ada', 's1')
    const elsewhere = await signedIn('ada', 's2')
    expect((await call('/api/v1/me', here)).status).toBe(200)

    const answer = await logout(await logoutToken('ada', 's1'))
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('no-store')

    expect((await call('/api/v1/me', here)).status).toBe(401)
    expect((await claim('daily', here)).status).toBe(401)
    expect((await askTicket(here)).status).toBe(401)
    expect((await call('/api/v1/me', elsewhere)).status).toBe(200)
  })

  it('accepts a retried call, and a session it never saw', async () => {
    expect((await logout(await logoutToken('nobody', 's9'))).status).toBe(200)
    expect((await logout(await logoutToken('nobody', 's9'))).status).toBe(200)
    expect(await db.revokedSession.count()).toBe(1)
  })

  it('tells whoever is listening', async () => {
    const heard = vi.fn()
    const stop = sessions.onRevoked(heard)
    await logout(await logoutToken('ada', 's1'))
    stop()
    await logout(await logoutToken('ada', 's2'))
    expect(heard.mock.calls).toEqual([['s1']])
  })

  const rejected: [string, TokenOptions][] = [
    ['an access token', { typ: 'at+jwt', audience: 'casino' }],
    ["another client's logout token", { audience: 'calendar-spa' }],
    ['another issuer', { issuer: 'https://evil.test' }],
    ['a token without the logout event', { claims: { events: {} } }],
    ['a token with a nonce', { claims: { events: LOGOUT_EVENTS, nonce: 'n' } }],
    ['a token naming no session', { claims: { sid: undefined } }],
    ['an expired token', { expires: Math.floor(Date.now() / 1000) - 60 }],
    ['an old token', { issuedAt: Math.floor(Date.now() / 1000) - 3600 }],
  ]

  it.each(rejected)('rejects %s', async (_name, options) => {
    expect((await logout(await logoutToken('ada', 's1', options))).status).toBe(400)
    expect(await db.revokedSession.count()).toBe(0)
  })

  it('rejects a foreign key and an empty request', async () => {
    const { privateKey } = await generateKeyPair('ES256')
    expect((await logout(await logoutToken('ada', 's1', { key: privateKey }))).status).toBe(400)
    expect((await app.request('/auth/backchannel-logout', { method: 'POST' })).status).toBe(400)
    expect(await db.revokedSession.count()).toBe(0)
  })
})

describe('socket tickets', () => {
  it('stands for the member once', async () => {
    const answer = await askTicket(await signedIn('ada', 's1'))
    expect(answer.status).toBe(200)
    expect(answer.body.expiresIn).toBe(TICKET_TTL_MS / 1000)
    expect(answer.headers.get('cache-control')).toBe('no-store')

    const grant = tickets.redeem(answer.body.ticket)
    const user = await db.user.findFirstOrThrow()
    expect(grant).toMatchObject({ userId: user.id, sid: 's1' })
    expect(grant!.scopes.has('casino.write')).toBe(true)
    expect(grant!.tokenExpiresAt).toBeGreaterThan(Date.now())
    expect(tickets.redeem(answer.body.ticket)).toBeNull()
  })

  it('lapses unused', async () => {
    const { body } = await askTicket(await signedIn('ada', 's1'))
    clock.now += TICKET_TTL_MS
    expect(tickets.redeem(body.ticket)).toBeNull()
  })

  it('dies with its session', async () => {
    const gone = (await askTicket(await signedIn('ada', 's1'))).body.ticket
    const kept = (await askTicket(await signedIn('ada', 's2'))).body.ticket
    await logout(await logoutToken('ada', 's1'))
    expect(tickets.redeem(gone)).toBeNull()
    expect(tickets.redeem(kept)).not.toBeNull()
  })

  it('keeps only a few per member', async () => {
    const bearer = await signedIn('ada', 's1')
    const first = (await askTicket(bearer)).body.ticket
    let last = first
    for (let i = 0; i < 8; i++) last = (await askTicket(bearer)).body.ticket
    expect(tickets.redeem(first)).toBeNull()
    expect(tickets.redeem(last)).not.toBeNull()
  })

  it('needs a token', async () => {
    expect((await call('/api/v1/streams/ticket', undefined, { method: 'POST' })).status).toBe(401)
  })
})

describe('rate limit on changes', () => {
  it('stops a member who hammers, not their reads', async () => {
    const bearer = await signedIn('hal', 's1')
    for (let i = 0; i < 20; i++) expect((await claim('daily', bearer)).status).toBe(200)
    const refused = await claim('daily', bearer)
    expect(refused.status).toBe(429)
    expect(refused.body.error).toBe('rate_limited')
    expect((await call('/api/v1/me', bearer)).status).toBe(200)
    clock.now += 1000
    expect((await claim('daily', bearer)).status).toBe(200)
  })
})
