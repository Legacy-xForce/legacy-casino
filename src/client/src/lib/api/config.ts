import { authEnabled } from '@/lib/auth/config'

/** The casino server's origin. Empty only for UI work with sign-in off (`VITE_AUTH_DISABLED`). */
export const apiUrl: string = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

/** Chips, claims and standings come from the server. It needs a token, so also sign-in. */
export const serverAccounts = authEnabled && apiUrl !== ''

/** Signed-in play without a server to play against: a build mistake, not a mode. */
export const serverMissing = authEnabled && apiUrl === ''
