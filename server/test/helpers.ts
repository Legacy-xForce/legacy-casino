import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { createApp } from '../src/app.ts'
import { createLogoutVerifier } from '../src/auth/logout.ts'
import { createSessions } from '../src/auth/sessions.ts'
import { createTickets } from '../src/auth/tickets.ts'
import { createVerifier } from '../src/auth/verify.ts'
import { createBlackjackTable, registerBlackjack, type DealShoe } from '../src/games/blackjack.ts'
import { createMarkets, registerMarkets } from '../src/markets.ts'
import { createPokerRoom, registerPoker, type DeckShoe } from '../src/games/poker.ts'
import { createRouletteTable, registerRoulette, type DecideRoulette } from '../src/games/roulette.ts'
import { createCrazyTable, registerCrazyTime, type DecideCrazy } from '../src/games/crazytime.ts'
import { createSocial, registerSocial } from '../src/social.ts'
import { createIntents } from '../src/live/intents.ts'
import { createDb, UserRole, type Db } from '../src/db.ts'
import { silentLogger } from '../src/log.ts'
import { testDatabaseUrl } from './databaseUrl.ts'

export const ISSUER = 'https://auth.test'

export const testDb = () => createDb(testDatabaseUrl())

/** TRUNCATE passes the append-only trigger, which guards rows, and cascades to everything owned. */
export async function wipe(db: Db) {
  await db.$executeRawUnsafe('TRUNCATE "User", "GameTable", "GameRound", "PredictionMarket", "LedgerTransaction", "RevokedSession" CASCADE')
}

export const addUser = (db: Db, name: string) =>
  db.user.create({ data: { oidcSub: `sub-${name}`, username: name, displayName: name, role: UserRole.USER } })

const signing = await generateKeyPair('ES256')
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(signing.publicKey)), kid: 'test', alg: 'ES256' }] })
export const verify = createVerifier(ISSUER, keys)
export const verifyLogout = createLogoutVerifier(ISSUER, keys, 'casino-spa')

export const LOGOUT_EVENTS = { 'http://schemas.openid.net/event/backchannel-logout': {} }

/** A logout token shaped like the ones Legacy Auth posts. */
export function logoutToken(name: string, sid: string, options: TokenOptions = {}) {
  return new SignJWT({ sid, events: LOGOUT_EVENTS, ...options.claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: options.typ ?? 'logout+jwt' })
    .setSubject(`sub-${name}`)
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? 'casino-spa')
    .setJti(crypto.randomUUID())
    .setIssuedAt(options.issuedAt)
    .setExpirationTime(options.expires ?? '2m')
    .sign(options.key ?? signing.privateKey)
}

export interface TokenOptions {
  claims?: JWTPayload
  issuer?: string
  audience?: string | string[]
  typ?: string
  expires?: string | number
  key?: CryptoKey
  issuedAt?: number
}

/** An access token shaped like the ones Legacy Auth's OIDC provider issues. */
export function token(name: string, options: TokenOptions = {}) {
  return new SignJWT({
    type: 'access',
    username: name,
    display_name: name.toUpperCase(),
    role: 'user',
    scope: 'casino.read casino.write',
    client_id: 'casino-spa',
    ...options.claims,
  })
    .setProtectedHeader({ alg: 'ES256', kid: 'test', typ: options.typ ?? 'at+jwt' })
    .setSubject(`sub-${name}`)
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? 'casino')
    .setIssuedAt()
    .setExpirationTime(options.expires ?? '5m')
    .sign(options.key ?? signing.privateKey)
}

/** The app on the test database, with a clock the test can move. */
export function testApp(
  db: Db,
  start = Date.parse('2026-03-10T12:00:00Z'),
  decide?: DecideCrazy,
  spinRoulette?: DecideRoulette,
  shoe?: DealShoe,
  deck?: DeckShoe,
) {
  const clock = { now: start }
  const tickets = createTickets(() => clock.now)
  const sessions = createSessions(db)
  const intents = createIntents({ db, log: silentLogger, now: () => clock.now })
  const sent: { to: string; event: string; payload: any }[] = []
  const deps = {
    db,
    log: silentLogger,
    now: () => clock.now,
    live: {
      publish: (to: string, event: string, payload: unknown) => void sent.push({ to, event, payload: structuredClone(payload) }),
      tell: (to: string, event: string, payload: unknown) => void sent.push({ to, event, payload }),
    },
  }
  const crazy = createCrazyTable({ ...deps, everyMs: 120_000, decide })
  registerCrazyTime(intents, crazy)
  const roulette = createRouletteTable({ ...deps, everyMs: 45_000, decide: spinRoulette })
  registerRoulette(intents, roulette)
  /** Members this test treats as without a connection. */
  const offline = new Set<string>()
  /** Internal ids this test treats as connected, for presence. */
  const online = new Set<string>()
  const blackjack = createBlackjackTable({ ...deps, shoe, live: { ...deps.live, online: (userId) => !offline.has(userId) } })
  registerBlackjack(intents, blackjack)
  const poker = createPokerRoom({ ...deps, shoe: deck, live: { ...deps.live, online: (userId) => !offline.has(userId) } })
  registerPoker(intents, poker)
  const markets = createMarkets(deps)
  registerMarkets(intents, markets)
  const social = createSocial({ ...deps, online: () => [...online] })
  registerSocial(intents, social)
  const app = createApp({
    social,
    games: { crazy, roulette, blackjack, poker },
    markets,
    db,
    verify,
    verifyLogout,
    sessions,
    tickets,
    intents,
    log: silentLogger,
    now: () => clock.now,
    config: { authIssuer: ISSUER, corsOrigins: ['https://casino.test'], version: 'test' },
  })
  const call = async (path: string, bearer?: string, init: RequestInit = {}) => {
    const response = await app.request(path, {
      ...init,
      headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...init.headers },
    })
    return { status: response.status, headers: response.headers, body: (await response.json()) as any }
  }
  return {
    app,
    clock,
    sessions,
    tickets,
    intents,
    crazy,
    roulette,
    blackjack,
    poker,
    markets,
    social,
    online,
    offline,
    sent,
    call,
    claim: (kind: 'daily' | 'bailout', bearer: string) => call(`/api/v1/claims/${kind}`, bearer, { method: 'POST' }),
  }
}
