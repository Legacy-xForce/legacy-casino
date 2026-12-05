export interface Config {
  databaseUrl: string
  port: number
  /** The Legacy Auth issuer; its JWKS verifies every access token. */
  authIssuer: string
  /** The web app's OIDC client: back-channel logout tokens are addressed to it. */
  clientId: string
  /** Browser origins allowed to call the API. */
  corsOrigins: string[]
  version: string
  /** Crazy Time opens a round this often (PLAN.md §7.2: every two minutes). */
  crazyEveryMs: number
  rouletteEveryMs: number
}

const DEFAULT_ORIGINS = 'https://casino.legacy-group.tech,https://legacy-casino.pages.dev,http://localhost:5173'

const url = (name: string, value: string) => {
  if (!URL.canParse(value)) throw new Error(`${name} is not a URL`)
  return value.replace(/\/$/, '')
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required')
  const port = Number(env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT is not a port number')
  const every = (name: string, seconds: number, least: number) => {
    const value = Number(env[name] || seconds)
    if (!(value >= least)) throw new Error(`${name} is at least ${least}`)
    return value * 1000
  }
  return {
    crazyEveryMs: every('CRAZY_ROUND_SECONDS', 120, 45),
    rouletteEveryMs: every('ROULETTE_ROUND_SECONDS', 45, 35),
    databaseUrl: env.DATABASE_URL,
    port,
    authIssuer: url('AUTH_ISSUER', env.AUTH_ISSUER || 'https://auth.legacy-group.tech'),
    clientId: env.OIDC_CLIENT_ID || 'casino-spa',
    corsOrigins: (env.CORS_ORIGINS || DEFAULT_ORIGINS)
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    version: env.APP_VERSION || 'dev',
  }
}
