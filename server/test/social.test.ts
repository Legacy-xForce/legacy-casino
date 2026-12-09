import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { LedgerType } from '../src/db.ts'
import { decide, playSpin } from '../src/games/slots.ts'
import { post } from '../src/ledger/ledger.ts'
import { silentLogger } from '../src/log.ts'
import { testApp, testDb, token, wipe } from './helpers.ts'

const db = testDb()
const { call, clock, intents, sent, social, online, claim } = testApp(db)

beforeEach(async () => {
  await wipe(db)
  sent.length = 0
  online.clear()
  clock.now += 60_000
})
afterAll(() => db.$disconnect())

async function member(name: string, chips = 100_000) {
  const bearer = await token(name)
  await call('/api/v1/me', bearer)
  const user = await db.user.findUniqueOrThrow({ where: { oidcSub: `sub-${name}` } })
  if (chips) await post(db, [{ userId: user.id, amount: chips, type: LedgerType.DAILY_CLAIM, idempotencyKey: `chips-${name}` }])
  return { bearer, id: user.id, sub: `sub-${name}` }
}

let seq = 0
const send = (userId: string, type: string, data: unknown) =>
  intents.dispatch(
    { userId, clientId: `client-${userId}`, connectionId: `c-${userId}`, scopes: new Set(['casino.write']) },
    { type, epoch: intents.epoch, seq: ++seq, data },
  )

describe('chat', () => {
  it('echoes a message to everyone, with who said it, and keeps it', async () => {
    const ada = await member('ada')
    expect(await send(ada.id, 'CHAT_SEND', { room: 'lobby', body: '  hello  ' })).toMatchObject({ ok: true })
    expect(sent).toContainEqual({
      to: 'lobby',
      event: 'chat:message',
      payload: expect.objectContaining({
        roomId: 'lobby',
        body: 'hello',
        userId: ada.sub,
        member: expect.objectContaining({ id: ada.sub }),
      }),
    })
    const page = await call('/api/v1/chat/lobby', ada.bearer)
    expect(page.body.messages.map((m: { body: string }) => m.body)).toEqual(['hello'])
    expect((await call('/api/v1/chat/poker', ada.bearer)).body.messages).toEqual([])
  })

  it('refuses an empty, a long or a badly addressed message', async () => {
    const ada = await member('ada')
    expect(await send(ada.id, 'CHAT_SEND', { room: 'lobby', body: '   ' })).toMatchObject({ ok: false, error: 'bad_request' })
    expect(await send(ada.id, 'CHAT_SEND', { room: 'lobby', body: 'x'.repeat(201) })).toMatchObject({ ok: false, error: 'bad_request' })
    expect(await send(ada.id, 'CHAT_SEND', { room: '../etc', body: 'hi' })).toMatchObject({ ok: false, error: 'bad_request' })
    expect(await db.chatMessage.count()).toBe(0)
  })

  it('slows down someone who floods a room', async () => {
    const ada = await member('ada')
    const acks = []
    for (let i = 0; i < 8; i++) acks.push(await send(ada.id, 'CHAT_SEND', { room: 'lobby', body: `m${i}` }))
    expect(acks.filter((ack) => ack.ok)).toHaveLength(5)
    expect(acks.at(-1)).toMatchObject({ ok: false, error: 'rate_limited' })
  })

  it('needs a token to read', async () => {
    expect((await call('/api/v1/chat/lobby')).status).toBe(401)
  })
})

describe('activity', () => {
  const win = (userId: string, multiple: number) =>
    playSpin(db, silentLogger, userId, { bet: 100, mode: 'base' }, (seed, id, data) => ({
      ...decide(seed, id, data),
      win: data.bet * multiple,
    }))

  it('announces a big win read from the ledger, once, and not a small one', async () => {
    const ada = await member('ada')
    const bob = await member('bob')
    await win(bob.id, 3)
    await win(ada.id, 40)
    await social.poll()
    await social.poll()
    const events = sent.filter((message) => message.event === 'activity:new')
    expect(events).toHaveLength(1)
    expect(events[0]!.payload).toMatchObject({ kind: 'SLOT_WIN', userId: ada.sub, multiplier: 40, member: { id: ada.sub } })
    expect((await call('/api/v1/activity', bob.bearer)).body.events).toHaveLength(1)
  })

  it('announces one big win per member in ten minutes', async () => {
    const ada = await member('ada')
    await win(ada.id, 40)
    await win(ada.id, 50)
    await social.poll()
    expect(sent.filter((message) => message.event === 'activity:new')).toHaveLength(1)
    clock.now += 10 * 60_000
    await win(ada.id, 60)
    await social.poll()
    expect(sent.filter((message) => message.event === 'activity:new')).toHaveLength(2)
  })

  it('announces a daily claim and a new market', async () => {
    const ada = await member('ada', 0)
    await claim('daily', ada.bearer)
    await db.predictionMarket.create({
      data: {
        creatorId: ada.id,
        resolverId: ada.id,
        question: 'Will it rain?',
        locksAt: new Date(Date.now() + 86_400_000),
        options: { create: [{ label: 'Yes' }, { label: 'No' }] },
      },
    })
    await social.poll()
    expect(
      sent
        .filter((m) => m.event === 'activity:new')
        .map((m) => m.payload.kind)
        .sort(),
    ).toEqual(['DAILY_CLAIM', 'MARKET_CREATED'])
  })
})

describe('presence', () => {
  it('lists members with a connection and where they say they are', async () => {
    const ada = await member('ada')
    const bob = await member('bob')
    online.add(ada.id)
    online.add(bob.id)
    expect(await send(ada.id, 'PRESENCE_SET', { place: 'Poker' })).toMatchObject({ ok: true })
    const here = await call('/api/v1/presence', bob.bearer)
    expect(here.body.online.map((m: { id: string }) => m.id).sort()).toEqual([ada.sub, bob.sub])
    expect(here.body.where).toEqual({ [ada.sub]: 'Poker' })
  })

  it('leaves out a member who is not connected', async () => {
    const ada = await member('ada')
    await send(ada.id, 'PRESENCE_SET', { place: 'Poker' })
    expect((await call('/api/v1/presence', ada.bearer)).body).toEqual({ online: [], where: {} })
  })
})
