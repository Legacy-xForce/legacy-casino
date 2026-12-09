/** OpenID Connect back-channel logout tokens (PLAN.md §2.2). */
import type { JWTVerifyGetKey } from 'jose'
import { ApiError } from '../errors.ts'
import { checkJwt } from './verify.ts'

const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout'

export interface Logout {
  sub: string
  sid: string
}

export type VerifyLogoutToken = (token: string) => Promise<Logout>

const refused = () => new ApiError('bad_request', 'The logout token was not accepted')

/** `clientId` is the web app's client: logout tokens are addressed to it, not to the API's audience. */
export function createLogoutVerifier(issuer: string, keys: JWTVerifyGetKey, clientId: string): VerifyLogoutToken {
  return async (token) => {
    const { sub, sid, events, nonce } = (await checkJwt(
      token,
      keys,
      { issuer, audience: clientId, typ: 'logout+jwt', requiredClaims: ['iat', 'jti'], maxTokenAge: '10m' },
      refused,
    )) as Record<string, unknown>
    const isLogout = typeof events === 'object' && events !== null && LOGOUT_EVENT in events
    // A nonce would make it an ID token in disguise. Legacy Auth always names the session.
    if (!isLogout || nonce !== undefined || typeof sub !== 'string' || !sub || typeof sid !== 'string' || !sid) throw refused()
    return { sub, sid }
  }
}
