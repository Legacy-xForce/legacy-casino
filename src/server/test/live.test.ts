import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { z } from '@hono/zod-openapi'
import { io, type Socket } from 'socket.io-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../src/errors.ts'
import { openRound, placeBet, voidRound } from '../src/ledger/rounds.ts'
import { createHub, type Hub } from '../src/live/hub.ts'
import { silentLogger } from '../src/log.ts'
import type { LiveAck, LiveHello, LiveIntent } from '../src/shared.ts'
import { logoutToken, testApp, testDb, token, wipe, type TokenOptions } from './helpers.ts'

const db = testDb()
const { app, call, claim, clock, tickets, sessions, intents } = testApp(db, Date.now())

const handled: string[] = []
intents.register('ECHO', {
  data: z.object({ text: z.string(), waitMs: z.number().optional() }),
  async handle({ data }) {
    await new Promise((done) => setTimeout(done, data.waitMs ?? 0))
    handled.push(data.text)
    if (data.text === 'refuse me') throw new ApiError('insufficient_funds', 'Not enough chips')
    if (data.text === 'break') throw new Error('secret detail')
    return { heard: data.text }
  },
})
intents.register('ACT', { data: z.undefined(), inRound: true, handle: async ({ roundId }) => ({ roundId }) })

let server: Server
let hub: Hub
let url: string
const open: Socket[] = []

beforeAll(async () => {
  server = await new Promise<Server>((done) => {
    const started = serve({ fetch: app.fetch, port: 0 }, () => done(started as Server))
  })
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  hub = createHub(server, {
    db,
    tickets,
    sessions,
    intents,
    corsOrigins: ['https://casino.test'],
    log: silentLogger,
    now: () => Date.now(),
  })
})
beforeEach(async () => {
  await wipe(db)
  handled.length = 0
  // Refill the allowances.
  clock.now += 60_000
})
afterEach(() => open.splice(0).forEach((socket) => socket.close()))
afterAll(async () => {
  await hub.close()
  await db.$disconnect()
})

const signedIn = (name: string, options: TokenOptions = {}) =>
  token(name, { ...options, claims: { sid: `sid-${name}`, ...options.claims } })

const ticketFor = async (bearer: string) => (await call('/api/v1/streams/ticket', bearer, { method: 'POST' })).body.ticket as string

const next = <T = any>(socket: Socket, event: string) => new Promise<T>((done) => socket.once(event, done))

function dial(auth: Record<string, unknown>, headers: Record<string, string> = {}) {
  const socket = io(url, { transports: ['websocket'], reconnection: false, auth, extraHeaders: headers, forceNew: true })
  open.push(socket)
  const hello = new Promise<LiveHello>((done, failed) => {
    socket.once('hello', done)
    socket.once('connect_error', (error) => failed(error))
  })
  return { socket, hello }
}

async function connect(bearer: string, clientId = 'client-one') {
  const { socket, hello } = dial({ ticket: await ticketFor(bearer), clientId })
  const welcome = await hello
  let seq = welcome.seq
  const send = (intent: Partial<LiveIntent> & { type: string }): Promise<LiveAck> =>
    socket.timeout(2000).emitWithAck('intent', { epoch: welcome.epoch, seq: intent.seq ?? ++seq, ...intent })
  const ask = (event: string, value: unknown) => socket.timeout(2000).emitWithAck(event, value) as Promise<{ ok: boolean }>
  return { socket, hello: welcome, send, ask }
}

const echo = (text: string, more: Partial<LiveIntent> = {}) => ({ type: 'ECHO', data: { text }, ...more })

describe('opening a connection', () => {
  it('takes a ticket once', async () => {
    const ticket = await ticketFor(await signedIn('ada'))
    const first = dial({ ticket, clientId: 'client-one' })
    await expect(first.hello).resolves.toMatchObject({ epoch: intents.epoch, seq: 0 })
    await expect(dial({ ticket, clientId: 'client-one' }).hello).rejects.toThrow('unauthorized')
  })

  it('takes nothing else, an access token included', async () => {
    const bearer = await signedIn('ada')
    for (const auth of [{}, { token: bearer, clientId: 'client-one' }, { ticket: bearer, clientId: 'client-one' }]) {
      await expect(dial(auth).hello).rejects.toThrow()
    }
    await expect(dial({ ticket: await ticketFor(bearer), clientId: 'x' }).hello).rejects.toThrow('bad_request')
  })

  it('refuses a page from another origin', async () => {
    const ticket = await ticketFor(await signedIn('ada'))
    await expect(dial({ ticket, clientId: 'client-one' }, { origin: 'https://evil.test' }).hello).rejects.toThrow()
    await expect(dial({ ticket, clientId: 'client-one' }, { origin: 'https://casino.test' }).hello).resolves.toBeDefined()
  })

  it('refuses a deactivated member', async () => {
    const ticket = await ticketFor(await signedIn('ada'))
    await db.user.updateMany({ data: { active: false } })
    await expect(dial({ ticket, clientId: 'client-one' }).hello).rejects.toThrow('unauthorized')
  })
})

describe('the end of a connection', () => {
  it('comes with logout, for that session only', async () => {
    const ada = await connect(await signedIn('ada'))
    const bob = await connect(await signedIn('bob'))
    const bye = next(ada.socket, 'bye')
    const gone = next(ada.socket, 'disconnect')
    await app.request('/auth/backchannel-logout', {
      method: 'POST',
      body: new URLSearchParams({ logout_token: await logoutToken('ada', 'sid-ada') }),
    })
    expect(await bye).toEqual({ reason: 'signed_out' })
    await gone
    expect(bob.socket.connected).toBe(true)
  })

  const lapsing = () => signedIn('ada', { expires: Math.floor(Date.now() / 1000) + 2 })

  it('comes when the token behind it lapses', async () => {
    const ada = await connect(await lapsing())
    expect(await next(ada.socket, 'bye')).toEqual({ reason: 'token_expired' })
  })

  it('is put off by a fresh ticket of the same member, and no one else', async () => {
    const ada = await connect(await lapsing())
    expect(await ada.ask('renew', await ticketFor(await signedIn('bob')))).toEqual({ ok: false })
    expect(await ada.ask('renew', await ticketFor(await signedIn('ada')))).toEqual({ ok: true })
    await new Promise((done) => setTimeout(done, 2200))
    expect(ada.socket.connected).toBe(true)
  })
})

describe('rooms', () => {
  it('sends everyone watching the same thing', async () => {
    const [ada, bob] = [await connect(await signedIn('ada')), await connect(await signedIn('bob'))]
    const heard = Promise.all([next(ada.socket, 'news'), next(bob.socket, 'news')])
    hub.publish('lobby', 'news', { n: 7 })
    expect(await heard).toEqual([{ n: 7 }, { n: 7 }])
  })

  it('lets a member watch what exists', async () => {
    const ada = await connect(await signedIn('ada'))
    const round = await db.$transaction((tx) => openRound(tx, { game: 'ROULETTE' }))
    expect(await ada.ask('subscribe', `round:${round.id}`)).toEqual({ ok: true })
    for (const room of ['round:nope', 'market:nope', 'table:nope', 'user:x', 'sid:sid-ada', 7]) {
      expect(await ada.ask('subscribe', room)).toEqual({ ok: false })
    }
    const heard = next(ada.socket, 'spin')
    hub.publish(`round:${round.id}`, 'spin', 1)
    expect(await heard).toBe(1)
  })

  it('keeps private word private', async () => {
    const [ada, bob] = [await connect(await signedIn('ada')), await connect(await signedIn('bob'))]
    const overheard: unknown[] = []
    bob.socket.on('cards', (cards) => overheard.push(cards))
    const heard = next(ada.socket, 'cards')
    const user = await db.user.findUniqueOrThrow({ where: { oidcSub: 'sub-ada' } })
    hub.tell(user.id, 'cards', ['As'])
    expect(await heard).toEqual(['As'])
    // Something later reaching Bob proves nothing of Ada's was on the way.
    const after = next(bob.socket, 'news')
    hub.publish('lobby', 'news', 1)
    await after
    expect(overheard).toEqual([])
  })
})

describe('intents', () => {
  it('are acted on and acknowledged', async () => {
    const ada = await connect(await signedIn('ada'))
    expect(await ada.send(echo('hi'))).toEqual({ ok: true, seq: 1, result: { heard: 'hi' } })
    expect(await ada.send(echo('refuse me'))).toMatchObject({ ok: false, seq: 2, error: 'insufficient_funds' })
    expect(await ada.send(echo('break'))).toEqual({ ok: false, seq: 3, error: 'internal', message: 'Something went wrong' })
  })

  it('are refused when repeated or overtaken', async () => {
    const ada = await connect(await signedIn('ada'))
    await ada.send(echo('one', { seq: 5 }))
    expect(await ada.send(echo('again', { seq: 5 }))).toMatchObject({ error: 'duplicate_intent' })
    expect(await ada.send(echo('older', { seq: 4 }))).toMatchObject({ error: 'stale_intent' })
    expect(handled).toEqual(['one'])
  })

  it('run once when two copies race', async () => {
    const ada = await connect(await signedIn('ada'))
    const acks = await Promise.all([ada.send(echo('once', { seq: 1 })), ada.send(echo('once', { seq: 1 }))])
    expect(acks.map((ack) => ack.ok).sort()).toEqual([false, true])
    expect(handled).toEqual(['once'])
  })

  it('stay spent across a reconnect, and apart between clients', async () => {
    const bearer = await signedIn('ada')
    const first = await connect(bearer)
    await first.send(echo('one'))
    first.socket.close()
    const back = await connect(bearer)
    expect(back.hello.seq).toBe(1)
    expect(await back.send(echo('replayed', { seq: 1 }))).toMatchObject({ error: 'duplicate_intent' })
    const tab = await connect(bearer, 'client-two')
    expect(tab.hello.seq).toBe(0)
    expect(await tab.send(echo('two'))).toMatchObject({ ok: true })
  })

  it('written for the server that was running before are stale', async () => {
    const ada = await connect(await signedIn('ada'))
    expect(await ada.send(echo('late', { epoch: 'before-restart' }))).toMatchObject({ error: 'stale_intent' })
    expect(handled).toEqual([])
  })

  it('are handled one at a time per member, in order', async () => {
    const ada = await connect(await signedIn('ada'))
    await Promise.all([ada.send({ type: 'ECHO', data: { text: 'slow', waitMs: 60 } }), ada.send(echo('quick'))])
    expect(handled).toEqual(['slow', 'quick'])
  })

  it('need casino.write, a known type and sound data', async () => {
    const reader = await connect(await signedIn('ada', { claims: { scope: 'casino.read' } }))
    expect(await reader.send(echo('no'))).toMatchObject({ error: 'forbidden' })
    const ada = await connect(await signedIn('bob'))
    expect(await ada.send({ type: 'NOPE' })).toMatchObject({ error: 'unknown_intent' })
    expect(await ada.send({ type: 'ECHO', data: { text: 7 } })).toMatchObject({ error: 'bad_request' })
    expect(await ada.socket.timeout(2000).emitWithAck('intent', 'junk')).toMatchObject({ ok: false, error: 'bad_request' })
    expect(handled).toEqual([])
  })

  it('for a round are refused once it has ended', async () => {
    const ada = await connect(await signedIn('ada'))
    const round = await db.$transaction((tx) => openRound(tx, { game: 'BLACKJACK' }))
    expect(await ada.send({ type: 'ACT', roundId: round.id })).toMatchObject({ ok: true, result: { roundId: round.id } })
    await db.$transaction((tx) => voidRound(tx, round.id))
    expect(await ada.send({ type: 'ACT', roundId: round.id })).toMatchObject({ error: 'round_closed' })
    expect(await ada.send({ type: 'ACT', roundId: 'nope' })).toMatchObject({ error: 'round_closed' })
    expect(await ada.send({ type: 'ACT' })).toMatchObject({ error: 'bad_request' })
  })

  it('are rate limited', async () => {
    const ada = await connect(await signedIn('ada'))
    const acks = await Promise.all(Array.from({ length: 25 }, () => ada.send(echo('x'))))
    expect(acks.filter((ack) => ack.ok)).toHaveLength(20)
    expect(acks.at(-1)).toMatchObject({ error: 'rate_limited' })
  })
})

describe('snapshot', () => {
  const snapshot = (bearer: string, client = 'client-one') => call(`/api/v1/state/snapshot?client=${client}`, bearer)

  it('gives a late joiner the open round, their stake and where their intents stand', async () => {
    const bearer = await signedIn('ada')
    await claim('daily', bearer)
    const user = await db.user.findFirstOrThrow()
    const round = await db.$transaction((tx) => openRound(tx, { game: 'ROULETTE' }))
    await db.$transaction((tx) => placeBet(tx, { roundId: round.id, userId: user.id, betKey: 'RED', amount: 50 }))
    const ada = await connect(bearer)
    await ada.send(echo('one'))

    const { status, body, headers } = await snapshot(bearer)
    expect(status).toBe(200)
    expect(headers.get('cache-control')).toBe('no-store')
    expect(body).toMatchObject({ epoch: intents.epoch, seq: 1, me: { id: 'sub-ada', balance: 950 } })
    expect(body.rounds).toEqual([
      { id: round.id, game: 'ROULETTE', seedHash: round.seedHash, startedAt: expect.any(String), bets: [{ betKey: 'RED', amount: 50 }] },
    ])
    expect(JSON.stringify(body)).not.toContain(round.seed)

    const other = await snapshot(await signedIn('bob'))
    expect(other.body).toMatchObject({ seq: 0, rounds: [{ id: round.id, bets: [] }] })

    await db.$transaction((tx) => voidRound(tx, round.id))
    expect((await snapshot(bearer)).body.rounds).toEqual([])
  })

  it('needs a client id', async () => {
    expect((await call('/api/v1/state/snapshot', await signedIn('ada'))).status).toBe(400)
  })
})
