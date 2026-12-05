export interface Profile {
  /** Stable account id (`sub`). Key accounts on this, never on the username. */
  id: string
  username: string
  displayName: string
  isAdmin: boolean
}

/**
 * Who the access token is for, for display. Nothing is trusted on the strength of
 * this: a backend must verify the token itself (PLAN.md §2.2).
 */
export function profileFromToken(accessToken: string): Profile | null {
  try {
    const payload = accessToken.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
    if (typeof claims.sub !== 'string' || typeof claims.username !== 'string') return null
    return {
      id: claims.sub,
      username: claims.username,
      displayName: typeof claims.display_name === 'string' && claims.display_name ? claims.display_name : claims.username,
      isAdmin: claims.role === 'admin',
    }
  } catch {
    return null
  }
}

/** A path inside this app, safe to navigate to after sign-in. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/'
  return /^\/(login|callback)([/?#]|$)/.test(value) ? '/' : value
}
