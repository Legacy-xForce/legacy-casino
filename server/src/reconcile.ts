/** `node dist/reconcile.js` reports balances that disagree with the ledger; `--fix` rebuilds them. */
import { loadConfig } from './config.ts'
import { createDb } from './db.ts'
import { findMismatches, rebuildBalance } from './ledger/reconcile.ts'
import { logger } from './log.ts'

const db = createDb(loadConfig().databaseUrl)
try {
  const mismatches = await findMismatches(db)
  for (const { userId, brokenEntries } of mismatches) logger.error('balance disagrees with the ledger', { userId, brokenEntries })
  if (process.argv.includes('--fix')) {
    for (const { userId } of mismatches) await rebuildBalance(db, userId)
    logger.info('balances rebuilt', { count: mismatches.length })
    process.exitCode = (await findMismatches(db)).length ? 1 : 0
  } else {
    logger.info('reconciliation done', { mismatches: mismatches.length })
    process.exitCode = mismatches.length ? 1 : 0
  }
} finally {
  await db.$disconnect()
}
