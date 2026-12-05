import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Absent while generating the client, which needs no database.
  datasource: { url: process.env.DATABASE_URL ?? '' },
})
