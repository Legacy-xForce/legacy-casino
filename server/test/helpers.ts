import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { createApp } from '../src/app.ts'
import { createVerifier } from '../src/auth/verify.ts'
import { createDb, UserRole, type Db } from '../src/db.ts'
import { silentLogger } from '../src/log.ts'
import { testDatabaseUrl } from './databaseUrl.ts'

export const ISSUER = 'https://auth.test'

export const testDb = () => createDb(testDatabaseUrl())

/** TRUNCATE passes the append-only trigger, which guards rows, and cascades to everything owned. */
export async function wipe(db: Db) {
  await db.$executeRawUnsafe('TRUNCATE "User", "GameTable", "GameRound", "PredictionMarket", "LedgerTransaction" CASCADE')
}

export const addUser = (db: Db, name: string) =>
  db.user.create({ data: { oidcSub: `sub-${name}`, username: name, displayName: name, role: UserRole.USER } })

const signing = await generateKeyPair('ES256')
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(signing.publicKey)), kid: 'test', alg: 'ES256' }] })
export const verify = createVerifier(ISSUER, keys)

export interface TokenOptions {
  claims?: JWTPayload
  issuer?: string
  audience?: string | string[]
  typ?: string
  expires?: string | number
  key?: CryptoKey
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
export function testApp(db: Db, start = Date.parse('2026-03-10T12:00:00Z')) {
  const clock = { now: start }
  const app = createApp({
    db,
    verify,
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
    call,
    claim: (kind: 'daily' | 'bailout', bearer: string) => call(`/api/v1/claims/${kind}`, bearer, { method: 'POST' }),
  }
}
