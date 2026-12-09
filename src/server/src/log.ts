/** One JSON object per line. Never pass balances, tokens or seeds (PLAN.md §8). */
export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
}

const write = (level: string, message: string, fields: Record<string, unknown> = {}) =>
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, message, ...fields })}\n`)

export const logger: Logger = {
  info: (message, fields) => write('info', message, fields),
  error: (message, fields) => write('error', message, fields),
}

export const silentLogger: Logger = { info: () => {}, error: () => {} }

export const describeError = (error: unknown) => (error instanceof Error ? (error.stack ?? error.message) : String(error))
