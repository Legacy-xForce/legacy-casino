import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.ts'

export { Prisma, LedgerType, UserRole } from './generated/prisma/client.ts'
export type { GameKind, RoundStatus, User } from './generated/prisma/client.ts'

export function createDb(databaseUrl: string): PrismaClient {
  // The adapter does not read `?schema=` from the URL itself.
  const schema = new URL(databaseUrl).searchParams.get('schema') ?? undefined
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }, { schema }) })
}

export type Db = PrismaClient
/** The client inside `db.$transaction`. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]
