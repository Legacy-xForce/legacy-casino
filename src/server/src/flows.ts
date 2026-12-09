/** `node dist/flows.js [days]` prints chips in and out over the last 14 days, or `days`. */
import { loadConfig } from './config.ts'
import { createDb } from './db.ts'
import { chipFlows } from './ledger/flows.ts'

const days = Number(process.argv[2] ?? 14)
if (!Number.isInteger(days) || days < 1) throw new Error('usage: node dist/flows.js [days]')
const db = createDb(loadConfig().databaseUrl)
try {
  process.stdout.write(`${JSON.stringify(await chipFlows(db, new Date(Date.now() - days * 86_400_000)), null, 2)}\n`)
} finally {
  await db.$disconnect()
}
