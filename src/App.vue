<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import '@fontsource-variable/jost/wght.css'
import '@fontsource-variable/jost/wght-italic.css'
import {
  Activity,
  ChevronLeft,
  CircleDot,
  Dices,
  Flame,
  LayoutGrid,
  LineChart,
  MessagesSquare,
  Palette,
  Spade,
  Trophy,
  Users,
} from '@lucide/vue'
import AppSwitcher from '@/components/AppSwitcher.vue'
import BrandMark from '@/components/BrandMark.vue'
import LoadErrorNotice from '@/components/LoadErrorNotice.vue'
import ServerNotice from '@/components/ServerNotice.vue'
import LivePresence from '@/components/LivePresence.vue'
import ProfileButton from '@/components/ProfileButton.vue'
import SocialDrawer from '@/components/SocialDrawer.vue'
import SynthBackdrop from '@/components/SynthBackdrop.vue'
import WalletPill from '@/components/WalletPill.vue'
import ShellControls from '@/components/stage/hud/ShellControls.vue'
import { installAudioUnlock, shell } from '@/components/stage/hud/shell'
import { LOGIN_PATH } from '@/lib/auth/config'
import { useAccountStore } from '@/stores/account'
import { useAuthStore } from '@/stores/auth'
import { useBlackjackStore } from '@/stores/blackjack'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import { usePokerStore } from '@/stores/poker'
import { clockText } from '@/lib/clock'
import { usePresenceStore } from '@/stores/presence'
import { useRealtimeStore, registerRealtime } from '@/stores/realtime'
import { useMarketsStore } from '@/stores/markets'
import { useRouletteStore } from '@/stores/roulette'
import { useSessionStore, type Theme } from '@/stores/session'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const account = useAccountStore()
const session = useSessionStore()
const realtime = useRealtimeStore()
const presence = usePresenceStore()
const blackjack = useBlackjackStore()
const poker = usePokerStore()
const crazy = useCrazyTimeStore()
const roulette = useRouletteStore()
const markets = useMarketsStore()

const immersive = computed(() => !!route.meta.immersive)
/** Full-bleed 3D landing (the lobby hall): icon rail, no top bar, controls float over the stage. */
const stage = computed(() => !!route.meta.stage)
const compact = computed(() => immersive.value || stage.value)

const nav = [
  { to: '/', label: 'Lobby', icon: LayoutGrid },
  { to: '/markets', label: 'Markets', icon: LineChart },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { to: '/activity', label: 'Activity', icon: Activity },
]
const games = [
  { to: '/games/crazy-time', label: 'Crazy Time', icon: Flame },
  { to: '/games/roulette', label: 'Roulette', icon: CircleDot },
  { to: '/games/slots', label: 'Esqueleto Explosivo', icon: Dices },
  { to: '/games/blackjack', label: 'Blackjack', icon: Spade },
  { to: '/games/poker', label: 'Poker', icon: Users },
]

const rooms: Record<string, { id: string; name: string }> = {
  blackjack: { id: 'table-2', name: 'Blackjack' },
  crazy: { id: 'crazy', name: 'Crazy Time' },
  roulette: { id: 'roulette', name: 'Roulette' },
  slots: { id: 'slots', name: 'Esqueleto Explosivo' },
  poker: { id: 'poker', name: 'Poker' },
}
const room = computed(() => rooms[String(route.name)] ?? { id: 'lobby', name: 'Lobby' })

// Others see where you are. A failed send only leaves the old place showing.
watch(
  () => [room.value.name, account.link] as const,
  ([name, link]) => {
    if (account.enabled && link === 'online') void account.intent('PRESENCE_SET', { place: name }).catch(() => {})
  },
  { immediate: true },
)

const THEMES: { id: Theme; name: string }[] = [
  { id: 'synthwave', name: 'Synthwave' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'vaporwave', name: 'Vaporwave' },
]
const themeIndex = computed(() =>
  Math.max(
    0,
    THEMES.findIndex((theme) => theme.id === session.theme),
  ),
)
const nextTheme = computed(() => THEMES[(themeIndex.value + 1) % THEMES.length]!)
function cycleTheme() {
  session.setTheme(nextTheme.value.id)
}

const countdown = computed(() => (crazy.spinning ? 'Spinning' : clockText(crazy.countdown)))

watch(
  () => route.fullPath,
  () => (shell.socialOpen = false),
)

// A session that ends while the app is open (revoked, signed out elsewhere) returns to the door.
watch(
  () => auth.signedIn,
  (signedIn, was) => {
    if (was && !signedIn) void router.replace({ path: LOGIN_PATH, query: { redirect: route.fullPath } })
  },
)

// Tables the server runs go on for everyone: follow them while signed in.
watch(
  () => auth.signedIn,
  (signedIn) => {
    for (const game of [crazy, roulette, blackjack, poker, markets]) {
      if (!game.server) continue
      if (signedIn) game.connect()
      else game.disconnect()
    }
  },
  { immediate: true },
)

// Coming back to the tab: claims and standings may have moved on elsewhere.
const onVisible = () => {
  if (document.visibilityState === 'visible' && auth.signedIn) void account.load()
}

let stopWatching: (() => void) | undefined
let ticker: number | undefined
onMounted(() => {
  document.documentElement.dataset.theme = session.theme
  registerRealtime()
  installAudioUnlock()
  stopWatching = auth.watchSession()
  document.addEventListener('visibilitychange', onVisible)
  ticker = window.setInterval(() => {
    session.tick()
    blackjack.tick()
    crazy.tick()
    roulette.tick()
  }, 1000)
})
onUnmounted(() => {
  window.clearInterval(ticker)
  stopWatching?.()
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <LoadErrorNotice />
  <!-- The door: no shell, nothing of the club, until there is a session. -->
  <RouterView v-if="route.meta.public" />
  <template v-else>
    <ServerNotice />
    <a href="#main" class="sr-only-focusable fixed left-3 top-3 z-[80] rounded-md bg-accent px-4 py-2 font-semibold text-on-accent"
      >Skip to content</a
    >

    <div
      class="app min-h-dvh lg:grid"
      :class="compact ? 'lg:grid-cols-[76px_minmax(0,1fr)]' : 'app--page lg:grid-cols-[256px_minmax(0,1fr)]'"
    >
      <SynthBackdrop v-if="!compact" />

      <!-- Desktop rail: full in pages, an icon strip in games -->
      <aside class="rail sticky top-0 hidden h-dvh flex-col lg:flex" :class="{ 'rail--icons': compact }" aria-label="Main">
        <RouterLink to="/" class="rail__brand" aria-label="Legacy, lobby">
          <BrandMark :variant="compact ? 'mark' : 'stacked'" />
        </RouterLink>

        <nav class="rail__nav" aria-label="Pages">
          <RouterLink
            v-for="item in nav"
            :key="item.to"
            :to="item.to"
            class="rail__link"
            :aria-label="compact ? item.label : undefined"
            :title="compact ? item.label : undefined"
          >
            <component :is="item.icon" :size="19" :stroke-width="1.75" />
            <span v-if="!compact">{{ item.label }}</span>
          </RouterLink>
        </nav>

        <p v-if="!compact" class="label-neon mb-1 mt-8 px-6">Rooms</p>
        <div v-else class="rail__sep" aria-hidden="true" />
        <nav class="rail__nav" aria-label="Rooms">
          <RouterLink
            v-for="game in games"
            :key="game.to"
            :to="game.to"
            class="rail__link"
            :aria-label="compact ? game.label : undefined"
            :title="compact ? game.label : undefined"
          >
            <component :is="game.icon" :size="19" :stroke-width="1.75" />
            <template v-if="!compact">
              <span class="flex-1">{{ game.label }}</span>
              <span v-if="game.to === '/games/crazy-time'" class="flex items-center gap-1.5 text-xs text-muted tabular">
                <span class="live-dot size-1.5 rounded-full bg-lose" aria-hidden="true" />{{ countdown }}
              </span>
            </template>
          </RouterLink>
        </nav>

        <div class="mt-auto flex flex-col gap-1 px-3 pb-4" :class="compact ? 'items-center' : ''">
          <button
            type="button"
            class="rail__link w-full"
            :aria-label="`Theme: ${THEMES[themeIndex]!.name}. Switch to ${nextTheme.name}`"
            :title="`Theme: ${THEMES[themeIndex]!.name}`"
            @click="cycleTheme"
          >
            <Palette :size="19" :stroke-width="1.75" />
            <span v-if="!compact" class="flex-1 text-left">{{ THEMES[themeIndex]!.name }}</span>
          </button>
          <p v-if="!compact" class="flex items-center gap-2 px-3 pt-2 text-xs text-muted" :title="`Last event: ${realtime.lastEvent}`">
            <span class="size-1.5 rounded-full" :class="realtime.mock || realtime.connected ? 'bg-win' : 'bg-lose'" aria-hidden="true" />
            {{ realtime.mock ? 'Practice feed' : realtime.connected ? 'Connected' : 'Reconnecting…'
            }}<template v-if="realtime.lastEvent !== '—'"> · {{ realtime.lastEvent }}</template>
          </p>
        </div>
      </aside>

      <!-- Main column -->
      <div class="flex min-h-dvh min-w-0 flex-col">
        <header v-if="!compact" class="topbar sticky top-0 z-30 flex h-16 items-center gap-2 px-4 lg:px-10">
          <RouterLink to="/" class="lg:hidden" aria-label="Legacy, lobby">
            <span class="block sm:hidden"><BrandMark variant="mark" /></span>
            <span class="hidden sm:block"><BrandMark variant="inline" /></span>
          </RouterLink>
          <div class="hidden items-center gap-3 lg:flex">
            <LivePresence :user-ids="presence.onlineUsers.map((user) => user.id)" :max="6" />
            <span class="text-sm text-muted"
              ><span class="tabular text-ink">{{ presence.onlineUsers.length }}</span> at the club</span
            >
          </div>

          <div class="ml-auto flex items-center gap-1.5">
            <WalletPill />
            <button
              type="button"
              class="hud-icon-btn relative !text-ink"
              :aria-expanded="shell.socialOpen"
              aria-haspopup="dialog"
              :aria-label="`Chat and activity, ${presence.onlineUsers.length} online`"
              title="Chat and activity"
              @click="shell.socialOpen = !shell.socialOpen"
            >
              <MessagesSquare :size="20" :stroke-width="1.75" />
              <span class="absolute right-1 top-1.5 size-2 rounded-full bg-accent" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="hud-icon-btn !text-ink lg:hidden"
              :aria-label="`Theme: ${THEMES[themeIndex]!.name}. Switch to ${nextTheme.name}`"
              @click="cycleTheme"
            >
              <Palette :size="20" :stroke-width="1.75" />
            </button>
            <ProfileButton />
            <AppSwitcher current="casino" />
          </div>
        </header>

        <main
          id="main"
          tabindex="-1"
          class="flex-1 outline-none"
          :class="immersive ? 'relative h-dvh overflow-y-auto' : stage ? 'relative' : 'page'"
        >
          <RouterView />
        </main>

        <!-- Mobile bottom nav -->
        <nav v-if="!immersive" class="bottombar fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 lg:hidden" aria-label="Pages">
          <RouterLink v-for="item in nav" :key="item.to" :to="item.to" class="bottombar__link">
            <component :is="item.icon" :size="21" :stroke-width="1.75" />
            {{ item.label }}
          </RouterLink>
        </nav>
      </div>
    </div>

    <!-- Games that do not use GameShell yet still get balance, sound, chat and a way back. -->
    <template v-if="(immersive && shell.gameShells === 0) || stage">
      <RouterLink
        v-if="immersive"
        to="/"
        class="hud-icon-btn hud-plate fixed left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40 lg:hidden"
        aria-label="Back to lobby"
      >
        <ChevronLeft :size="22" />
      </RouterLink>
      <ShellControls class="fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40" />
    </template>

    <SocialDrawer v-model:open="shell.socialOpen" :room-id="room.id" :room-name="room.name" />
  </template>
</template>

<style scoped>
/* Keeps the backdrop (z-index -1) inside the page, above the document background. */
.app--page {
  isolation: isolate;
}
.rail {
  background:
    linear-gradient(180deg, color-mix(in oklab, var(--c-accent) 10%, transparent), transparent 34%),
    color-mix(in oklab, var(--c-surface) 88%, transparent);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
  border-right: 1px solid var(--c-line);
}
/* A neon tube down the rail's edge. */
.rail::after {
  content: '';
  position: absolute;
  inset: 0 -1px 0 auto;
  width: 1px;
  background: linear-gradient(180deg, var(--c-accent), var(--c-neon-violet) 45%, var(--c-accent-2) 80%, transparent);
  opacity: 0.75;
}
.rail__brand {
  display: block;
  padding: 1.75rem 1.5rem 2rem;
  border-radius: 4px;
}
.rail--icons .rail__brand {
  display: grid;
  place-items: center;
  padding: 1.25rem 0 1.5rem;
}
.rail__nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-inline: 0.75rem;
}
.rail__link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.85rem;
  min-height: 44px;
  padding: 0 0.75rem;
  border-radius: 10px;
  font-size: 0.9375rem;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: var(--c-muted);
  cursor: pointer;
  transition:
    color 0.15s ease,
    background-color 0.15s ease;
}
.rail__link:hover {
  color: var(--c-ink);
  background: color-mix(in oklab, var(--c-surface-3) 70%, transparent);
}
.rail__link.router-link-exact-active,
.rail__link.router-link-active:not([href='/']) {
  color: var(--c-ink);
  background: linear-gradient(
    90deg,
    color-mix(in oklab, var(--c-accent) 26%, transparent),
    color-mix(in oklab, var(--c-accent) 4%, transparent) 90%
  );
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 28%, transparent);
}
.rail__link.router-link-exact-active::before,
.rail__link.router-link-active:not([href='/'])::before {
  content: '';
  position: absolute;
  left: -0.75rem;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: 999px;
  background: var(--c-accent);
  box-shadow: 0 0 10px var(--c-accent);
}
.rail__link.router-link-exact-active :deep(svg),
.rail__link.router-link-active:not([href='/']) :deep(svg) {
  color: var(--c-accent);
  filter: drop-shadow(0 0 6px var(--c-accent));
}
.rail--icons .rail__nav {
  align-items: center;
  padding-inline: 0;
}
.rail--icons .rail__link {
  justify-content: center;
  width: 48px;
  height: 48px;
  padding: 0;
}
.rail__sep {
  width: 28px;
  height: 1px;
  margin: 1rem auto;
  background: var(--c-line-strong);
}

.topbar {
  background: color-mix(in oklab, var(--c-base) 72%, transparent);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--c-line);
}

.page {
  width: 100%;
  max-width: 1240px;
  margin-inline: auto;
  padding: 1.5rem 1rem calc(6.5rem + env(safe-area-inset-bottom));
}
@media (min-width: 1024px) {
  .page {
    padding: 2.5rem 2.5rem 4rem;
  }
}

.bottombar {
  padding-bottom: env(safe-area-inset-bottom);
  background: color-mix(in oklab, var(--c-surface) 94%, transparent);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-top: 1px solid var(--c-line-strong);
  box-shadow: 0 -8px 26px -18px var(--c-accent);
}
.bottombar__link {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 58px;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--c-muted);
}
.bottombar__link.router-link-exact-active,
.bottombar__link.router-link-active:not([href='/']) {
  color: var(--c-accent);
}
.bottombar__link.router-link-exact-active::before,
.bottombar__link.router-link-active:not([href='/'])::before {
  content: '';
  position: absolute;
  top: -1px;
  left: 30%;
  right: 30%;
  height: 2px;
  background: var(--g-neon);
  box-shadow: 0 0 10px var(--c-accent);
}
</style>
