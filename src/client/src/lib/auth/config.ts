/** Sign-in settings. `import.meta.env` is read here and nowhere else in auth. */
const env = import.meta.env

/** Off only when asked: CI browser checks and local UI work run without a Legacy account. */
export const authEnabled = env.VITE_AUTH_DISABLED !== 'true'
export const authUrl: string = (env.VITE_AUTH_URL || 'https://auth.legacy-group.tech').replace(/\/$/, '')
export const clientId: string = env.VITE_OIDC_CLIENT_ID || 'casino-spa'

export const CALLBACK_PATH = '/callback'
export const LOGIN_PATH = '/login'

/** The profile (name, picture, password, passkeys) is managed at Legacy Auth. */
export const accountSettingsUrl = `${authUrl}/settings`
export const profilePictureUrl = (userId: string) => `${authUrl}/auth/profile-picture/${encodeURIComponent(userId)}`
