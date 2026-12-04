import { createRouter, createWebHistory } from 'vue-router'
import LobbyView from '@/views/LobbyView.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'lobby', component: LobbyView, meta: { title: 'Lobby', stage: true } },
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
    { path: '/lab', name: 'lab', component: () => import('@/views/LabView.vue'), meta: { title: 'Look lab', immersive: true } },
    ...(import.meta.env.DEV
      ? [
          {
            path: '/hud',
            name: 'hud',
            component: () => import('@/components/stage/hud/HudDemo.vue'),
            meta: { title: 'HUD reference', immersive: true },
          },
          { path: '/voices', name: 'voices', component: () => import('@/views/VoicesView.vue'), meta: { title: 'Voice test' } },
        ]
      : []),
  ],
  scrollBehavior: () => ({ top: 0 }),
})
