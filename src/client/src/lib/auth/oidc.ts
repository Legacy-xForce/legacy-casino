/**
 * Legacy Auth's OpenID Provider: authorization code + PKCE as a public client (no
 * secret). Loaded on demand so the entry bundle does not carry the OAuth library.
 */
import * as oauth from 'oauth4webapi'
import { authUrl, CALLBACK_PATH, clientId } from './config'
import { AuthError, AuthRejectedError, SignInDeniedError } from './errors'

const RESOURCE = 'urn:legacy:casino'
/** `offline_access` gets a refresh token; the OP only grants it with `prompt=consent`. */
const SCOPES = 'openid profile offline_access casino.read casino.write'
const PENDING_KEY = 'lc-oidc-pending'
const TIMEOUT_MS = 15_000

export interface Grant {
  accessToken: string
  refreshToken: string
  /** Epoch ms. */
  expiresAt: number
}

export interface SignInResult extends Grant {
  idToken: string
  returnTo: string
}

interface PendingSignIn {
  state: string
  nonce: string
  verifier: string
  returnTo: string
}

const issuer = new URL(authUrl)
const client: oauth.Client = { client_id: clientId, id_token_signed_response_alg: 'ES256' }
const clientAuth = oauth.None()

const httpOptions = () => ({
  signal: AbortSignal.timeout(TIMEOUT_MS),
  // Only a local OP runs on plain http.
  ...(issuer.protocol === 'http:' ? { [oauth.allowInsecureRequests]: true } : {}),
})

let discovery: Promise<oauth.AuthorizationServer> | null = null

/** Turns library and network failures into the AuthError family. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthError) throw error
    if (error instanceof oauth.ResponseBodyError) {
      // A 4xx with an OAuth error is a refusal (invalid_grant, invalid_target); 429 is not.
      if (error.status >= 400 && error.status < 500 && error.status !== 429) throw new AuthRejectedError()
      throw new AuthError('The sign-in server is busy. Try again in a moment.')
    }
    if (error instanceof TypeError || (error as Error).name === 'TimeoutError') {
      throw new AuthError("Can't reach Legacy Auth. Check your connection and try again.")
    }
    throw new AuthError('Unexpected answer from the sign-in server.')
  }
}

function server(): Promise<oauth.AuthorizationServer> {
  discovery ??= guarded(async () => oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, httpOptions()))).catch(
    (error: unknown) => {
      discovery = null
      throw error
    },
  )
  return discovery
}

const redirectUri = () => window.location.origin + CALLBACK_PATH

function readGrant(response: oauth.TokenEndpointResponse): Grant {
  if (!response.refresh_token) throw new AuthError('The sign-in server sent no refresh token.')
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresAt: Date.now() + (response.expires_in ?? 300) * 1000,
  }
}

/**
 * The URL that starts a sign-in. Keeps the PKCE verifier, state and nonce in
 * sessionStorage (this tab only) for `finishSignIn`. `switchAccount` makes the OP
 * ask for credentials even when a Legacy session exists.
 */
export async function signInUrl(returnTo: string, switchAccount = false): Promise<string> {
  const as = await server()
  const pending: PendingSignIn = {
    state: oauth.generateRandomState(),
    nonce: oauth.generateRandomNonce(),
    verifier: oauth.generateRandomCodeVerifier(),
    returnTo,
  }
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  const url = new URL(as.authorization_endpoint!)
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPES,
    resource: RESOURCE,
    prompt: switchAccount ? 'login consent' : 'consent',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await oauth.calculatePKCECodeChallenge(pending.verifier),
    code_challenge_method: 'S256',
  }).toString()
  return url.toString()
}

function takePending(): PendingSignIn | null {
  const raw = sessionStorage.getItem(PENDING_KEY)
  sessionStorage.removeItem(PENDING_KEY)
  try {
    return raw ? (JSON.parse(raw) as PendingSignIn) : null
  } catch {
    return null
  }
}

/** Completes a sign-in from the OP's redirect to `/callback`. */
export async function finishSignIn(callbackUrl: URL): Promise<SignInResult> {
  const pending = takePending()
  if (!pending) throw new AuthError('That sign-in expired. Please try again.')
  return guarded(async () => {
    const as = await server()
    let params: URLSearchParams
    try {
      params = oauth.validateAuthResponse(as, client, callbackUrl, pending.state)
    } catch (error) {
      if (error instanceof oauth.AuthorizationResponseError && error.error === 'access_denied') throw new SignInDeniedError()
      throw new AuthError('Sign-in failed. Please try again.')
    }
    const response = await oauth.authorizationCodeGrantRequest(as, client, clientAuth, params, redirectUri(), pending.verifier, {
      ...httpOptions(),
      additionalParameters: { resource: RESOURCE },
    })
    const result = await oauth.processAuthorizationCodeResponse(as, client, response, {
      expectedNonce: pending.nonce,
      requireIdToken: true,
    })
    return { ...readGrant(result), idToken: result.id_token!, returnTo: pending.returnTo }
  })
}

/**
 * Trades the refresh token for a new grant. The OP rotates it on every use and revokes
 * the whole grant if an old one comes back, so callers run one refresh at a time.
 */
export async function refreshGrant(refreshToken: string): Promise<Grant> {
  return guarded(async () => {
    const as = await server()
    const response = await oauth.refreshTokenGrantRequest(as, client, clientAuth, refreshToken, {
      ...httpOptions(),
      additionalParameters: { resource: RESOURCE },
    })
    return readGrant(await oauth.processRefreshTokenResponse(as, client, response))
  })
}

/** Where to send the browser to end the OP session (every Legacy app signed in through it). */
export async function signOutUrl(idToken: string | null): Promise<string> {
  const as = await server()
  const url = new URL(as.end_session_endpoint!)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('post_logout_redirect_uri', window.location.origin + '/')
  if (idToken) url.searchParams.set('id_token_hint', idToken)
  return url.toString()
}
