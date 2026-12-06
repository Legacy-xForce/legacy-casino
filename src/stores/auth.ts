import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { authEnabled, LOGIN_PATH, profilePictureUrl } from '@/lib/auth/config'
import { AuthError, AuthRejectedError, SignInDeniedError } from '@/lib/auth/errors'
import { withRefreshLock } from '@/lib/auth/lock'
import { profileFromToken, safeReturnPath, type Profile } from '@/lib/auth/profile'
import { serverAccounts } from '@/lib/api/config'
import { applyIdentity } from '@/mock/data'

/** The refresh token and ID token (sign-out hint). The access token never leaves memory. */
export const GRANT_KEY = 'lc-oidc'
/** Refresh early enough that a request never leaves with a token about to lapse. */
const MARGIN_MS = 60_000
const RETRY_MS = 30_000

interface StoredGrant {
  refreshToken: string
  idToken: string | null
}

const oidc = () => import('@/lib/auth/oidc')

function loadGrant(): StoredGrant | null {
  try {
    const stored = JSON.parse(localStorage.getItem(GRANT_KEY) ?? 'null') as Partial<StoredGrant> | null
    if (typeof stored?.refreshToken !== 'string') return null
    return { refreshToken: stored.refreshToken, idToken: stored.idToken ?? null }
  } catch {
    return null
  }
}

const saveGrant = (grant: StoredGrant) => localStorage.setItem(GRANT_KEY, JSON.stringify(grant))

export const useAuthStore = defineStore('auth', () => {
  const access = shallowRef<{ token: string; expiresAt: number } | null>(null)
  const profile = shallowRef<Profile | null>(null)
  /** For the sign-in screen: why the last sign-in or session ended. */
  const error = ref<string | null>(null)
  const denied = ref(false)
  const signedIn = computed(() => profile.value !== null)

  let refreshing: Promise<void> | null = null
  let restoring: Promise<boolean> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function schedule(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(() => void refresh().catch(() => {}), Math.max(delay, 5000))
  }

  function accept(grant: { accessToken: string; expiresAt: number }) {
    const next = profileFromToken(grant.accessToken)
    if (!next) throw new AuthError('The sign-in server sent a token this app cannot read.')
    access.value = { token: grant.accessToken, expiresAt: grant.expiresAt }
    profile.value = next
    error.value = null
    denied.value = false
    // With a casino server the token's subject is the account id the tables name; the mock cast keeps its own.
    applyIdentity({ ...next, id: serverAccounts ? next.id : undefined, avatarUrl: profilePictureUrl(next.id) })
    schedule(grant.expiresAt - Date.now() - MARGIN_MS)
  }

  function end(message: string | null) {
    clearTimeout(timer)
    access.value = null
    profile.value = null
    restoring = null
    error.value = message
  }

  async function rotate() {
    await withRefreshLock(async () => {
      // Read inside the lock: another tab may have rotated the token or signed out.
      const stored = loadGrant()
      if (!stored) throw new AuthRejectedError()
      const next = await (await oidc()).refreshGrant(stored.refreshToken)
      saveGrant({ ...stored, refreshToken: next.refreshToken })
      accept(next)
    })
  }

  /**
   * One refresh at a time. A refusal (revoked, expired, access removed, signed out in
   * another app) ends the session; a network failure keeps it and retries.
   */
  function refresh(): Promise<void> {
    refreshing ??= rotate()
      .catch((failure: unknown) => {
        if (failure instanceof AuthRejectedError) {
          localStorage.removeItem(GRANT_KEY)
          end(failure.message)
        } else if (access.value) {
          schedule(RETRY_MS)
        }
        throw failure
      })
      .finally(() => {
        refreshing = null
      })
    return refreshing
  }

  /** Resumes the stored session once per page load. Returns whether one is active. */
  function restore(): Promise<boolean> {
    if (signedIn.value) return Promise.resolve(true)
    restoring ??= (async () => {
      if (!loadGrant()) return false
      try {
        await refresh()
      } catch (failure) {
        if (!(failure instanceof AuthRejectedError)) {
          error.value = failure instanceof AuthError ? failure.message : 'Sign-in failed. Please try again.'
          // Transient: the next navigation tries again.
          restoring = null
        }
      }
      return signedIn.value
    })()
    return restoring
  }

  /** A valid access token for the API, refreshing first when it is about to expire. */
  async function getAccessToken(): Promise<string | null> {
    if (access.value && access.value.expiresAt - Date.now() < MARGIN_MS) await refresh().catch(() => {})
    return access.value?.token ?? null
  }

  /** Sends the browser to Legacy Auth. */
  async function signIn(returnTo = '/', switchAccount = false) {
    error.value = null
    try {
      window.location.assign(await (await oidc()).signInUrl(safeReturnPath(returnTo), switchAccount))
    } catch (failure) {
      error.value = failure instanceof AuthError ? failure.message : 'Sign-in failed. Please try again.'
    }
  }

  /** Completes the OP's redirect. Returns the path to continue at. */
  async function completeSignIn(callbackUrl: URL): Promise<string> {
    try {
      const result = await (await oidc()).finishSignIn(callbackUrl)
      accept(result)
      saveGrant({ refreshToken: result.refreshToken, idToken: result.idToken })
      return safeReturnPath(result.returnTo)
    } catch (failure) {
      end(failure instanceof AuthError ? failure.message : 'Sign-in failed. Please try again.')
      denied.value = failure instanceof SignInDeniedError
      return LOGIN_PATH
    }
  }

  /** Signs out here and at Legacy Auth, which signs out every Legacy app. */
  async function signOut() {
    const idToken = loadGrant()?.idToken ?? null
    localStorage.removeItem(GRANT_KEY)
    let url = LOGIN_PATH
    try {
      url = await (await oidc()).signOutUrl(idToken)
    } catch {
      // Offline: the local session is gone; the OP one ends on its own timeout.
    }
    // A full load either way, so nothing of this member's session stays in memory.
    window.location.assign(url)
  }

  /** Keeps tabs in step and catches up after sleep. Returns a stop function. */
  function watchSession(): () => void {
    if (!authEnabled) return () => {}
    const onStorage = (event: StorageEvent) => {
      // Only our key: an unrelated `localStorage.clear()` reports a null key.
      if (event.key !== GRANT_KEY || event.newValue !== null || !signedIn.value) return
      end(new AuthRejectedError().message)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !access.value) return
      if (access.value.expiresAt - Date.now() < MARGIN_MS) void refresh().catch(() => {})
    }
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }

  return { profile, error, denied, signedIn, restore, refresh, getAccessToken, signIn, completeSignIn, signOut, watchSession }
})
