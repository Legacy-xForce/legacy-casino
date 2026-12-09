import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { serverAccounts, serverMissing } from './lib/api/config'
import { router } from './router'
import { useAccountStore } from './stores/account'
import { useAuthStore } from './stores/auth'
import './style.css'

if (serverMissing) {
  // Nothing here can run without the server: say so, rather than showing made-up chips.
  const notice = document.createElement('p')
  notice.setAttribute('role', 'alert')
  notice.style.cssText = 'font:16px system-ui;max-width:32rem;margin:20vh auto;padding:0 1rem;color:#e5e7eb'
  notice.textContent = 'This build has no casino server. Set VITE_API_URL to the server and build again.'
  document.getElementById('app')!.replaceChildren(notice)
  throw new Error('VITE_API_URL is not set')
}

const app = createApp(App).use(createPinia()).use(router)

/** How long the first render waits for the member's chips before showing without them. */
const ACCOUNT_WAIT_MS = 2500

// So the tables open on the member's real balance, not on zero.
async function loadAccount() {
  if (!serverAccounts || !useAuthStore().signedIn) return
  await Promise.race([useAccountStore().load(), new Promise((resolve) => setTimeout(resolve, ACCOUNT_WAIT_MS))])
}

// The first navigation settles the session, so stores are built knowing who is signed in.
// A failed first navigation still mounts, so the failure can be shown (router `onError`).
void router
  .isReady()
  .then(loadAccount)
  .catch(() => {})
  .finally(() => app.mount('#app'))
