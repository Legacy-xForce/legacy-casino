<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ClubRoster from '@/components/lobby/ClubRoster.vue'
import MemberLedger from '@/components/lobby/MemberLedger.vue'
import PositionsLedger from '@/components/lobby/PositionsLedger.vue'
import RoomCrazy from '@/components/lobby/RoomCrazy.vue'
import RoomExplosivo from '@/components/lobby/RoomExplosivo.vue'
import RoomRoulette from '@/components/lobby/RoomRoulette.vue'
import RoomTable from '@/components/lobby/RoomTable.vue'
import StationNav from '@/components/lobby/StationNav.vue'
import { greeting, useClub } from '@/components/lobby/useClub'
import { rememberEntered, STATION_IDS, takeEntered, useStations, type StationId } from '@/components/lobby/useStations'
import GameStage from '@/components/stage/GameStage.vue'
import { usePresenceStore } from '@/stores/presence'
import { useSessionStore } from '@/stores/session'
import { prefersReducedMotion, supportsWebGL2 } from '@/three/core/support'
import type { GameScene } from '@/three/core/types'
import type { LobbyScene } from '@/three/games/lobby'

/**
 * The lobby: the Legacy club after dark, retrowave. With WebGL2, a full-screen 3D
 * hall with four stations; the neon name plates pinned over them are the links
 * (on phones, a swipeable card per station instead). Without WebGL2 (or if the
 * hall fails to load), the 2D rooms. The member's plaque, who is in tonight and
 * open positions sit below in both.
 *
 * Query: ?t=<seconds> freezes the hall clock (screenshots).
 */
const session = useSessionStore()
const presence = usePresenceStore()
const route = useRoute()
const router = useRouter()
const { occupancy, roster, houseLine } = useClub()
const { stations, snapshot } = useStations()

const hello = greeting()
const inTonight = computed(() => presence.onlineUsers.filter((user) => user.id !== session.user.id).length)

// ---- 3D or 2D
const failed = ref(false)
const hall3d = computed(() => supportsWebGL2() && !failed.value)
const frozenTime = route.query.t !== undefined ? Number(route.query.t) : null
const factory = () => import('@/three/games/lobby').then((m) => m.createScene)

// ---- Layout: carousel on narrow / portrait screens.
const narrow = ref(false)
let narrowQuery: MediaQueryList | null = null
const onNarrow = () => (narrow.value = !!narrowQuery?.matches)

// ---- Hall state
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const scene = shallowRef<LobbyScene | null>(null)
const hot = ref<StationId | null>(null)
const active = ref<StationId | null>(null)
const entering = ref<StationId | null>(null)
const list = computed(() => STATION_IDS.map((id) => stations.value[id]))

function onReady(next: GameScene) {
  const lobby = next as LobbyScene
  scene.value = lobby
  if (narrow.value) {
    active.value ??= 'crazy'
    lobby.select(active.value)
  }
  const from = takeEntered()
  if (from && !narrow.value) lobby.arrive(from)
  lobby.setHover(hot.value)
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__lobby = { stage: stageRef.value?.stage, scene: lobby }
}

function setHot(id: StationId | null) {
  hot.value = id
  scene.value?.setHover(id)
}
function select(id: StationId | null) {
  if (narrow.value && !id) return
  active.value = id
  scene.value?.select(id)
}

let alive = true
onBeforeUnmount(() => (alive = false))

async function enter(id: StationId) {
  if (entering.value) return
  entering.value = id
  rememberEntered(id)
  const lobby = scene.value
  if (lobby && !prefersReducedMotion()) {
    // Never hold the member hostage to an animation.
    await Promise.race([lobby.enter(id), new Promise((resolve) => setTimeout(resolve, 1400))])
  }
  // The member may have navigated elsewhere during the flight.
  if (!alive) return
  await router.push(stations.value[id].to)
}

function onPick(id: string) {
  if ((STATION_IDS as readonly string[]).includes(id)) void enter(id as StationId)
}

// ---- Pointer over the canvas: hover via the stage's hit test; horizontal drag = next/previous.
let raf = 0
let drag: { x: number; y: number; id: number } | null = null
function onPointerMove(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || entering.value) return
  cancelAnimationFrame(raf)
  const { clientX, clientY } = event
  raf = requestAnimationFrame(() => {
    const id = (stageRef.value?.stage?.hitTest(clientX, clientY) ?? null) as StationId | null
    if (id !== hot.value) setHot(id && STATION_IDS.includes(id) ? id : null)
  })
}
function onPointerLeave() {
  cancelAnimationFrame(raf)
  if (hot.value) setHot(null)
}
function onPointerDown(event: PointerEvent) {
  drag = { x: event.clientX, y: event.clientY, id: event.pointerId }
}
function onPointerUp(event: PointerEvent) {
  const start = drag
  drag = null
  if (!start || start.id !== event.pointerId) return
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return
  const n = STATION_IDS.length
  const from = active.value ? STATION_IDS.indexOf(active.value) : dx < 0 ? -1 : n
  select(STATION_IDS[(from + (dx < 0 ? 1 : -1) + n) % n]!)
}

function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  // Arrow keys walk the hall when nothing else wants them.
  if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !narrow.value && hall3d.value && (!target || target === document.body || target.id === 'main')) {
    const n = STATION_IDS.length
    const from = active.value ? STATION_IDS.indexOf(active.value) : event.key === 'ArrowRight' ? -1 : n
    select(STATION_IDS[(from + (event.key === 'ArrowRight' ? 1 : -1) + n) % n]!)
    return
  }
  if (event.key !== 'Escape' || narrow.value || !active.value) return
  if (target?.closest('input, textarea, [role="dialog"]')) return
  select(null)
}

onMounted(() => {
  narrowQuery = matchMedia('(max-width: 719px), (max-aspect-ratio: 9/10)')
  narrowQuery.addEventListener('change', onNarrow)
  onNarrow()
  if (narrow.value) active.value = 'crazy'
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', onNarrow)
  window.removeEventListener('keydown', onKey)
  cancelAnimationFrame(raf)
})

const plateFor = (id: string) => stations.value[id as StationId]
const hrefOf = (id: string) => router.resolve(stations.value[id as StationId].to).href

function onPlateClick(event: MouseEvent, id: StationId) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  void enter(id)
}

/** Left/Right walk the plates (and the camera with them), Escape steps back. */
function onPlateKey(event: KeyboardEvent, id: StationId) {
  const n = STATION_IDS.length
  const index = STATION_IDS.indexOf(id)
  let next = -1
  if (event.key === 'ArrowRight') next = (index + 1) % n
  else if (event.key === 'ArrowLeft') next = (index - 1 + n) % n
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = n - 1
  if (next < 0) return
  event.preventDefault()
  const target = STATION_IDS[next]!
  select(target)
  const plates = [...document.querySelectorAll<HTMLElement>('[data-plate]')]
  plates.find((el) => el.getAttribute('href') === hrefOf(target))?.focus()
}
</script>

<template>
  <div class="lobby" :class="{ 'lobby--hall': hall3d }">
    <!-- The hall (3D), full screen. The station name plates over it are the links. -->
    <section v-if="hall3d" class="hall" aria-labelledby="hall-title">
      <div
        class="hall__stage"
        :class="{ 'is-entering': entering }"
        @pointermove="onPointerMove"
        @pointerleave="onPointerLeave"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
      >
        <GameStage
          ref="stageRef"
          :factory="factory"
          :snapshot="snapshot"
          :frozen-time="frozenTime"
          label="Opening the club"
          @ready="onReady"
          @pick="onPick"
          @error="failed = true"
        >
          <template #anchor="{ anchor }">
            <a
              v-if="!narrow && plateFor(anchor.id)"
              :href="hrefOf(anchor.id)"
              class="plate pointer-events-auto"
              :class="[`plate--${anchor.id}`, { 'is-hot': hot === anchor.id || active === anchor.id }]"
              :aria-label="plateFor(anchor.id)!.label"
              data-plate
              @click="onPlateClick($event, anchor.id as StationId)"
              @keydown="onPlateKey($event, anchor.id as StationId)"
              @focus="setHot(anchor.id as StationId)"
              @blur="setHot(null)"
              @pointerenter="setHot(anchor.id as StationId)"
              @pointerleave="setHot(null)"
            >
              <span class="plate__name">
                {{ plateFor(anchor.id)!.name }}
                <span v-if="plateFor(anchor.id)!.live" class="plate__live" aria-hidden="true">Live</span>
              </span>
              <span class="plate__line tabular">{{ plateFor(anchor.id)!.line }}</span>
              <span class="plate__who">{{ plateFor(anchor.id)!.who }}</span>
            </a>
          </template>
        </GameStage>

        <div class="hall__hello" :class="{ 'is-away': active && !narrow }">
          <p class="hall__eyebrow">Legacy <span aria-hidden="true">·</span> after dark</p>
          <h1 id="hall-title" class="hall__title">{{ hello }}, <em>{{ session.user.displayName }}</em></h1>
          <p class="hall__line">
            <span class="tabular">{{ inTonight }}</span> {{ inTonight === 1 ? 'friend is' : 'friends are' }} in tonight<template v-if="houseLine">. {{ houseLine }}.</template><template v-else>.</template>
          </p>
        </div>

        <p v-if="!narrow" class="hall__hint" aria-hidden="true">
          <template v-if="active">Esc for the whole room · ← → to walk</template>
          <template v-else>Pick a room · drag or ← → to walk</template>
        </p>
        <a v-if="!narrow" href="#club" class="hall__more">The club tonight</a>

        <StationNav v-if="narrow" class="hall__nav" :stations="list" :hot="hot" :active="active" carousel @hover="setHot" @select="select" @enter="enter" />
      </div>
    </section>

    <div id="club" class="lobby__page">
      <!-- The 2D lobby (no WebGL2, or the hall failed to load) -->
      <template v-if="!hall3d">
        <header class="door">
          <div class="door__hello">
            <h1 class="h-display door__title">
              {{ hello }},<br />
              <em>{{ session.user.displayName }}.</em>
            </h1>
            <p class="door__line">
              <span class="tabular text-ink">{{ inTonight }}</span> {{ inTonight === 1 ? 'friend is' : 'friends are' }} in tonight<template v-if="houseLine">. {{ houseLine }}.</template>
              <template v-else>.</template>
            </p>
          </div>
          <MemberLedger class="door__plaque" />
        </header>

        <section class="rooms" aria-label="Rooms">
          <RoomCrazy class="rooms__crazy" :players="occupancy.crazy" />
          <RoomRoulette class="rooms__roulette" :players="occupancy.roulette" />
          <RoomExplosivo class="rooms__slots" :players="occupancy.slots" />
          <div class="rooms__cards">
            <p class="label-deco rooms__cardlabel">The card room</p>
            <RoomTable game="blackjack" :players="occupancy.blackjack" class="rooms__table" />
            <RoomTable game="poker" :players="occupancy.poker" class="rooms__table" />
          </div>
        </section>
      </template>

      <!-- Below the rooms -->
      <div class="after" :class="{ 'after--hall': hall3d }">
        <MemberLedger v-if="hall3d" class="after__plaque" />
        <ClubRoster :rows="roster" class="after__roster" />
        <PositionsLedger class="after__positions" />
      </div>

      <p class="lobby__fine">Play chips only. Nothing here is real money.</p>
    </div>
  </div>
</template>

<style scoped>
.lobby {
  container-type: inline-size;
}

/* ── the hall: full screen ── */
.hall__stage {
  position: relative;
  height: 100dvh;
  min-height: 520px;
  overflow: hidden;
  touch-action: pan-y;
  background: #030008;
  /* Station colours for the DOM that floats over the scene. */
  --tint-slots: var(--c-neon-pink);
  --tint-blackjack: var(--c-neon-cyan);
  --tint-crazy: var(--c-neon-amber);
  --tint-roulette: var(--c-win);
  --tint-poker: var(--c-neon-violet);
}
.hall__stage::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: #000;
  opacity: 0;
  transition: opacity 0.5s ease-in 0.55s;
}
.hall__stage.is-entering::after {
  opacity: 1;
}

.hall__hello {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  padding: calc(env(safe-area-inset-top) + 4rem) 1.25rem 3rem;
  pointer-events: none;
  background: linear-gradient(180deg, rgb(3 0 8 / 0.82), rgb(3 0 8 / 0.4) 65%, transparent);
  color: var(--c-neon-ink);
}
.hall__hello {
  transition: opacity 0.4s ease;
}
.hall__hello.is-away {
  opacity: 0;
}
.hall__eyebrow {
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: var(--c-neon-cyan);
  text-shadow: 0 0 12px color-mix(in oklab, var(--c-neon-cyan) 70%, transparent);
}
.hall__title {
  margin-top: 0.4rem;
  font-family: var(--font-sans);
  font-size: clamp(1.9rem, 7.5cqw, 4.25rem);
  font-weight: 300;
  line-height: 1;
  letter-spacing: -0.01em;
  text-transform: uppercase;
  text-shadow: 0 2px 24px rgb(0 0 0 / 0.7);
}
.hall__title em {
  display: inline-block;
  padding-right: 0.08em;
  font-style: italic;
  font-weight: 700;
  /* Chrome-sunset lettering. */
  background: linear-gradient(180deg, #fff9d6 0%, var(--c-neon-amber) 42%, var(--c-neon-pink) 78%, #b0127a 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 14px color-mix(in oklab, var(--c-neon-pink) 55%, transparent));
}
.hall__line {
  margin-top: 0.7rem;
  max-width: 34rem;
  font-size: 0.9375rem;
  color: color-mix(in oklab, var(--c-neon-ink) 78%, transparent);
  text-shadow: 0 1px 12px rgb(0 0 0 / 0.9);
}
.hall__hint {
  position: absolute;
  right: 1.5rem;
  bottom: 1.25rem;
  pointer-events: none;
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: color-mix(in oklab, var(--c-neon-ink) 60%, transparent);
}
.hall__more {
  position: absolute;
  left: 50%;
  bottom: 1.1rem;
  transform: translateX(-50%);
  padding: 0.45rem 1rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  text-decoration: none;
  color: var(--c-neon-ink);
  border: 1px solid color-mix(in oklab, var(--c-neon-cyan) 55%, transparent);
  background: rgb(3 0 8 / 0.55);
  box-shadow: 0 0 16px color-mix(in oklab, var(--c-neon-cyan) 25%, transparent);
}
.hall__more::after {
  content: ' ↓';
}
.hall__more:focus-visible {
  outline: 2px solid var(--c-neon-cyan);
  outline-offset: 3px;
}
.hall__nav {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(env(safe-area-inset-bottom) + 4.75rem);
}

/* Neon name plates pinned over the stations: these are the links. */
.plate {
  --tint: var(--c-neon-pink);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  padding: 0.4rem 0.9rem 0.45rem;
  border: 1px solid transparent;
  border-radius: 4px;
  color: var(--c-neon-ink);
  text-decoration: none;
  white-space: nowrap;
  outline: none;
  transition: transform 0.4s var(--ease-out-quint), border-color 0.3s ease, background-color 0.3s ease, box-shadow 0.3s ease;
}
.plate--blackjack {
  --tint: var(--tint-blackjack);
}
.plate--crazy {
  --tint: var(--tint-crazy);
}
.plate--roulette {
  --tint: var(--tint-roulette);
}
.plate--poker {
  --tint: var(--tint-poker);
}
.plate--slots {
  --tint: var(--tint-slots);
}
.plate__name {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-family: var(--font-sans);
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  text-shadow:
    0 0 6px color-mix(in oklab, var(--tint) 90%, transparent),
    0 0 18px color-mix(in oklab, var(--tint) 60%, transparent),
    0 1px 2px rgb(0 0 0 / 0.9);
}
.plate__live {
  padding: 0.05rem 0.4rem;
  border-radius: 3px;
  font-size: 0.625rem;
  letter-spacing: 0.18em;
  color: #1a0010;
  background: var(--c-neon-pink);
  text-shadow: none;
  box-shadow: 0 0 10px var(--c-neon-pink);
}
.plate__line,
.plate__who {
  max-height: 0;
  overflow: hidden;
  font-size: 0.8125rem;
  opacity: 0;
  transition: max-height 0.35s ease, opacity 0.3s ease;
}
.plate__line {
  color: color-mix(in oklab, var(--tint) 45%, white);
}
.plate__who {
  color: color-mix(in oklab, var(--c-neon-ink) 70%, transparent);
}
.plate:hover,
.plate.is-hot,
.plate:focus-visible {
  transform: translateY(-10px);
  border-color: var(--tint);
  background: rgb(8 2 20 / 0.74);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  box-shadow:
    0 0 0 1px color-mix(in oklab, var(--tint) 30%, transparent),
    0 0 22px color-mix(in oklab, var(--tint) 45%, transparent),
    inset 0 0 18px color-mix(in oklab, var(--tint) 18%, transparent);
}
.plate:focus-visible {
  outline: 2px solid var(--c-neon-ink);
  outline-offset: 3px;
}
.plate:hover .plate__name,
.plate.is-hot .plate__name,
.plate:focus-visible .plate__name {
  font-size: 1rem;
}
.plate.is-hot .plate__line,
.plate.is-hot .plate__who,
.plate:focus-visible .plate__line,
.plate:focus-visible .plate__who {
  max-height: 1.4em;
  opacity: 1;
}

/* ── below the hall ── */
.lobby__page {
  width: 100%;
  max-width: 1240px;
  margin-inline: auto;
  padding: 2.5rem 1rem calc(6.5rem + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 2.5rem;
  scroll-margin-top: 1rem;
}
.lobby:not(.lobby--hall) .lobby__page {
  padding-top: 4.5rem;
}

/* ── door (2D) ── */
.door {
  display: grid;
  gap: 1.75rem;
  align-items: end;
}
.door__title {
  font-size: clamp(2.75rem, 9cqw, 4.5rem);
  font-weight: 500;
}
.door__title em {
  font-style: italic;
  color: var(--c-brass);
}
.door__line {
  margin-top: 1rem;
  max-width: 34rem;
  font-size: 1.0625rem;
  color: var(--c-muted);
}

/* ── rooms (2D) ── */
.rooms {
  display: grid;
  gap: 1rem;
}
.rooms__cards {
  display: grid;
  gap: 1rem;
  align-content: start;
}
.rooms__cardlabel {
  margin-top: 0.75rem;
  margin-bottom: -0.25rem;
}

.after {
  display: grid;
  gap: 2.5rem;
  container-type: inline-size;
}
.lobby__fine {
  font-size: 0.8125rem;
  color: var(--c-muted);
  text-align: center;
}

@media (min-width: 1024px) {
  .lobby__page {
    padding: 3.5rem 2.5rem 4rem;
  }
}
@container (min-width: 720px) {
  .hall__hello {
    left: 2.75rem;
    right: auto;
    top: auto;
    bottom: 3.25rem;
    max-width: 44rem;
    padding: 0;
    background: none;
  }
  .door {
    grid-template-columns: minmax(0, 1fr) minmax(320px, 400px);
    gap: 2.5rem;
  }
  .rooms {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    gap: 1.25rem;
  }
  .rooms__crazy,
  .rooms__roulette {
    grid-column: 1 / -1;
  }
  .rooms__cards {
    gap: 1.25rem;
    grid-template-rows: 1fr 1fr;
  }
  .rooms__cardlabel {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
}
@container (min-width: 860px) {
  .after {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    gap: 3rem;
  }
  .after--hall {
    grid-template-columns: minmax(300px, 4fr) minmax(0, 4fr) minmax(0, 5fr);
    gap: 2.5rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .plate,
  .plate__line,
  .plate__who,
  .hall__hello,
  .hall__stage::after {
    transition: none;
  }
}
</style>
