import { createRouter, createWebHistory } from 'vue-router'
import { authEnabled, CALLBACK_PATH, LOGIN_PATH } from '@/lib/auth/config'
import { safeReturnPath } from '@/lib/auth/profile'
import { useAuthStore } from '@/stores/auth'
import { failedPath } from '@/lib/loadError'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: LOGIN_PATH, name: 'login', component: () => import('@/views/SignInView.vue'), meta: { title: 'Sign in', public: true } },
    { path: CALLBACK_PATH, name: 'callback', component: { render: () => null }, meta: { title: 'Signing in', public: true } },
    { path: '/', name: 'lobby', component: () => import('@/views/LobbyView.vue'), meta: { title: 'Lobby', stage: true } },
    { path: '/markets', name: 'markets', component: () => import('@/views/MarketsView.vue'), meta: { title: 'Markets' } },
    { path: '/markets/:id', name: 'market', component: () => import('@/views/MarketDetailView.vue'), meta: { title: 'Market' } },
    { path: '/leaderboard', name: 'leaderboard', component: () => import('@/views/LeaderboardView.vue'), meta: { title: 'Leaderboard' } },
    { path: '/activity', name: 'activity', component: () => import('@/views/ActivityView.vue'), meta: { title: 'Activity' } },
    {
      path: '/games/blackjack',
      name: 'blackjack',
      component: () => import('@/views/BlackjackView.vue'),
      meta: { title: 'Blackjack', immersive: true },
    },
    {
      path: '/games/crazy-time',
      name: 'crazy',
      component: () => import('@/views/CrazyTimeView.vue'),
      meta: { title: 'Crazy Time', immersive: true },
    },
    {
      path: '/games/roulette',
      name: 'roulette',
      component: () => import('@/views/RouletteView.vue'),
      meta: { title: 'Roulette', immersive: true },
    },
    {
      path: '/games/slots',
      name: 'slots',
      component: () => import('@/views/ExplosivoView.vue'),
      meta: { title: 'Esqueleto Explosivo', immersive: true },
    },
    { path: '/games/poker', name: 'poker', component: () => import('@/views/PokerView.vue'), meta: { title: 'Poker', immersive: true } },
    ...(import.meta.env.DEV
      ? [
          { path: '/lab', name: 'lab', component: () => import('@/views/LabView.vue'), meta: { title: 'Look lab', immersive: true } },
          {
            path: '/hud',
            name: 'hud',
            component: () => import('@/components/stage/hud/HudDemo.vue'),
            meta: { title: 'HUD reference', immersive: true },
          },
          { path: '/voices', name: 'voices', component: () => import('@/views/VoicesView.vue'), meta: { title: 'Voice test' } },
        ]
      : []),
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue'), meta: { title: 'Not found' } },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.afterEach((to, _from, failure) => {
  if (failure) return
  failedPath.value = null
  document.title = to.meta.title ? `${String(to.meta.title)} · Legacy` : 'Legacy'
})
// A page's files could not be fetched, or opening it threw: say so rather than stay put in silence.
router.onError((_error, to) => (failedPath.value = to.fullPath))

/**
 * Every page needs a Legacy Auth session; `meta.public` marks the exceptions. The OP's
 * redirect to `/callback` is completed here, before anything renders.
 */
router.beforeEach(async (to) => {
  if (!authEnabled) return true
  const auth = useAuthStore()
  if (to.path === CALLBACK_PATH) {
    return { path: await auth.completeSignIn(new URL(to.fullPath, window.location.origin)), replace: true }
  }
  const signedIn = await auth.restore()
  if (to.name === 'login') return signedIn ? { path: safeReturnPath(to.query.redirect) } : true
  if (signedIn || to.meta.public) return true
  return { name: 'login', query: to.fullPath === '/' ? {} : { redirect: to.fullPath } }
})
