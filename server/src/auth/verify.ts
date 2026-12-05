/** Legacy Auth access tokens (PLAN.md §2.2). */
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { ApiError } from '../errors.ts'

export const AUDIENCE = 'casino'
export type Scope = 'casino.read' | 'casino.write'

export interface Principal {
  /** Stable account id (`sub`). */
  sub: string
  username: string
  displayName: string
  isAdmin: boolean
  scopes: ReadonlySet<string>
}

export type VerifyToken = (token: string) => Promise<Principal>

export const remoteKeys = (issuer: string): JWTVerifyGetKey => createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

const refused = () => new ApiError('unauthorized', 'The access token was not accepted')

export function createVerifier(issuer: string, keys: JWTVerifyGetKey): VerifyToken {
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: AUDIENCE,
      algorithms: ['ES256'],
      // RFC 9068: what the OIDC provider issues. ID, logout and legacy password tokens are not this.
      typ: 'at+jwt',
      requiredClaims: ['sub', 'exp'],
    }).catch((error: unknown) => {
      // A bad token is the caller's fault; keys we cannot fetch are not.
      if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout) && error.code !== 'ERR_JOSE_GENERIC') throw refused()
      throw new ApiError('auth_unavailable', 'Sign-in keys are unavailable')
    })
    const { sub, username, display_name: displayName, role, scope } = payload as Record<string, unknown>
    if (typeof sub !== 'string' || !sub || typeof username !== 'string' || !username || typeof scope !== 'string') throw refused()
    return {
      sub,
      username,
      displayName: typeof displayName === 'string' && displayName ? displayName : username,
      isAdmin: role === 'admin',
      scopes: new Set(scope.split(' ').filter(Boolean)),
    }
  }
}
