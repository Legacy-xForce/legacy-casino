import { authEnabled } from '@/lib/auth/config'

/** The casino server's origin, or empty to run on mock data. */
export const apiUrl: string = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

/** Chips, claims and standings come from the server. It needs a token, so also sign-in. */
export const serverAccounts = authEnabled && apiUrl !== ''
