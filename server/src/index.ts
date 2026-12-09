import type { Server } from 'node:http'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { createLogoutVerifier } from './auth/logout.ts'
import { createSessions } from './auth/sessions.ts'
import { createTickets } from './auth/tickets.ts'
import { createVerifier, remoteKeys } from './auth/verify.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db.ts'
import { createBlackjackTable, registerBlackjack } from './games/blackjack.ts'
import { createCrazyTable, registerCrazyTime } from './games/crazytime.ts'
import { registerSlots } from './games/slots.ts'
import { createPokerRoom, registerPoker } from './games/poker.ts'
import { createRouletteTable, registerRoulette } from './games/roulette.ts'
import type { Broadcast } from './games/wheel.ts'
import { createHub, type Hub } from './live/hub.ts'
import { createIntents } from './live/intents.ts'
import { findMismatches } from './ledger/reconcile.ts'
import { voidAbandonedRounds } from './ledger/rounds.ts'
import { describeError, logger } from './log.ts'
import { createMarkets, registerMarkets } from './markets.ts'
import { createSocial, registerSocial } from './social.ts'

const RECONCILE_EVERY_MS = 6 * 3_600_000

const config = loadConfig()
const db = createDb(config.databaseUrl)
// Before listening: no request may meet a round left over from the last process.
const voided = await voidAbandonedRounds(db)
if (voided) logger.info('voided rounds left open by the last run', { voided })

const keys = remoteKeys(config.authIssuer)
const sessions = createSessions(db)
const tickets = createTickets()
const intents = createIntents({ db, log: logger })
registerSlots(intents, { db, log: logger })
// The tables are built before the connection that carries what they say.
let hub: Hub | undefined
const live: Broadcast = {
  publish: (room, event, payload) => hub?.publish(room, event, payload),
  tell: (userId, event, payload) => hub?.tell(userId, event, payload),
}
const crazy = createCrazyTable({ db, log: logger, live, everyMs: config.crazyEveryMs })
registerCrazyTime(intents, crazy)
const roulette = createRouletteTable({ db, log: logger, live, everyMs: config.rouletteEveryMs })
registerRoulette(intents, roulette)
const seats = { ...live, online: (userId: string) => hub?.online(userId) ?? false }
const blackjack = createBlackjackTable({ db, log: logger, live: seats })
registerBlackjack(intents, blackjack)
const poker = createPokerRoom({ db, log: logger, live: seats })
registerPoker(intents, poker)
const markets = createMarkets({ db, log: logger, live })
registerMarkets(intents, markets)
const social = createSocial({ db, log: logger, live, online: () => hub?.onlineIds() ?? [] })
registerSocial(intents, social)
const app = createApp({
  db,
  config,
  log: logger,
  verify: createVerifier(config.authIssuer, keys),
  verifyLogout: createLogoutVerifier(config.authIssuer, keys, config.clientId),
  sessions,
  tickets,
  intents,
  games: { crazy, roulette, blackjack, poker },
  markets,
  social,
})

async function reconcile() {
  try {
    for (const { userId, brokenEntries } of await findMismatches(db)) {
      logger.error('balance disagrees with the ledger', { userId, brokenEntries })
    }
  } catch (error) {
    logger.error('reconciliation failed', { error: describeError(error) })
  }
}
void reconcile()
const timer = setInterval(reconcile, RECONCILE_EVERY_MS)

const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => logger.info('listening', { port, version: config.version }))

// `serve` types its result as any of Node's servers; without TLS options it is the plain one.
hub = createHub(server as Server, {
  db,
  tickets,
  sessions,
  intents,
  corsOrigins: config.corsOrigins,
  log: logger,
  onPresence: social.changed,
})

crazy.start()
roulette.start()
blackjack.start()
markets.start()
poker.start()
social.start()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    clearInterval(timer)
    crazy.stop()
    roulette.stop()
    blackjack.stop()
    markets.stop()
    poker.stop()
    social.stop()
    void hub!.close().then(async () => {
      await db.$disconnect()
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  })
}
