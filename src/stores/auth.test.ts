import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, AuthRejectedError, SignInDeniedError } from '@/lib/auth/errors'
import { profileFromToken, safeReturnPath } from '@/lib/auth/profile'
import { YOU } from '@/mock/data'
import { GRANT_KEY, useAuthStore } from './auth'

const oidc = vi.hoisted(() => ({ refreshGrant: vi.fn(), finishSignIn: vi.fn(), signInUrl: vi.fn(), signOutUrl: vi.fn() }))
vi.mock('@/lib/auth/oidc', () => oidc)

function token(claims: Record<string, unknown>) {
  const bytes = new TextEncoder().encode(JSON.stringify(claims))
  return `h.${Buffer.from(bytes).toString('base64url')}.s`
}
const ACCESS = token({ sub: 'abc', username: 'leo', display_name: 'Léo', role: 'admin' })
const grant = (refreshToken: string) => ({ accessToken: ACCESS, refreshToken, expiresAt: Date.now() + 900_000 })

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})
const stored = () => JSON.parse(storage.get(GRANT_KEY) ?? 'null')

beforeEach(() => {
  storage.clear()
  vi.resetAllMocks()
  setActivePinia(createPinia())
})

describe('auth store', () => {
  it('stays signed out, without a request, when nothing is stored', async () => {
    expect(await useAuthStore().restore()).toBe(false)
    expect(oidc.refreshGrant).not.toHaveBeenCalled()
  })

  it('restores with one refresh however many ask, and keeps the rotated token', async () => {
    storage.set(GRANT_KEY, JSON.stringify({ refreshToken: 'r1', idToken: 'id' }))
    oidc.refreshGrant.mockResolvedValue(grant('r2'))
    const auth = useAuthStore()
    expect(await Promise.all([auth.restore(), auth.restore(), auth.refresh()])).toEqual([true, true, undefined])
    expect(oidc.refreshGrant).toHaveBeenCalledTimes(1)
    expect(stored()).toEqual({ refreshToken: 'r2', idToken: 'id' })
    expect(await auth.getAccessToken()).toBe(ACCESS)
    expect(YOU).toMatchObject({ id: 'u-you', displayName: 'Léo', username: 'leo', isAdmin: true })
  })

  it('forgets a refused grant', async () => {
    storage.set(GRANT_KEY, JSON.stringify({ refreshToken: 'r1' }))
    oidc.refreshGrant.mockRejectedValue(new AuthRejectedError())
    const auth = useAuthStore()
    expect(await auth.restore()).toBe(false)
    expect(stored()).toBeNull()
    expect(auth.error).toContain('session ended')
  })

  it('keeps the grant through a network failure and tries again', async () => {
    storage.set(GRANT_KEY, JSON.stringify({ refreshToken: 'r1' }))
    oidc.refreshGrant.mockRejectedValueOnce(new AuthError('offline')).mockResolvedValue(grant('r2'))
    const auth = useAuthStore()
    expect(await auth.restore()).toBe(false)
    expect(stored().refreshToken).toBe('r1')
    expect(await auth.restore()).toBe(true)
  })

  it('completes a sign-in and returns where it started', async () => {
    oidc.finishSignIn.mockResolvedValue({ ...grant('r1'), idToken: 'id', returnTo: '/markets' })
    const auth = useAuthStore()
    expect(await auth.completeSignIn(new URL('https://casino.test/callback?code=c'))).toBe('/markets')
    expect(auth.signedIn).toBe(true)
    expect(stored()).toEqual({ refreshToken: 'r1', idToken: 'id' })
  })

  it('sends a refused account back to the door and says why', async () => {
    oidc.finishSignIn.mockRejectedValue(new SignInDeniedError())
    const auth = useAuthStore()
    expect(await auth.completeSignIn(new URL('https://casino.test/callback?error=access_denied'))).toBe('/login')
    expect(auth.denied).toBe(true)
    expect(auth.signedIn).toBe(false)
  })
})

describe('profile and return paths', () => {
  it('reads UTF-8 claims and rejects what is not a token', () => {
    expect(profileFromToken(ACCESS)?.displayName).toBe('Léo')
    expect(profileFromToken('nonsense')).toBeNull()
  })

  it('only returns to paths inside the app', () => {
    expect(safeReturnPath('/markets/m2?x=1')).toBe('/markets/m2?x=1')
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/login', '/callback?code=1', undefined, ['/a']]) {
      expect(safeReturnPath(bad)).toBe('/')
    }
  })
})
