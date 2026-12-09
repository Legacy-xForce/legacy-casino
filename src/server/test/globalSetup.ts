import { execFileSync } from 'node:child_process'
import { testDatabaseUrl } from './databaseUrl.ts'

export default function setup() {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, stdio: 'pipe' })
}
