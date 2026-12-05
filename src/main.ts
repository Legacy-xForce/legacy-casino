import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './style.css'

const app = createApp(App).use(createPinia()).use(router)

// The first navigation settles the session, so stores are built knowing who is signed in.
void router.isReady().finally(() => app.mount('#app'))
