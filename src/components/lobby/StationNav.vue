<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import LivePresence from '@/components/LivePresence.vue'
import EnterMark from './EnterMark.vue'
import type { StationFacts, StationId } from './useStations'

/**
 * The real controls of the 3D hall: one link per station, in hall order.
 *
 * - Wide screens: a ledger of four entrances under the stage. Hover and focus light
 *   the station in the hall; Left/Right visit the neighbours, Escape steps back.
 * - Narrow screens: a swipeable carousel (scroll-snap), one big entrance at a time;
 *   the centred one is the station the hall shows.
 * Activating a link calls `enter` (the camera flies in, then the route changes).
 */
const props = defineProps<{
  stations: StationFacts[]
  /** Station lit in the hall (hover or focus). */
  hot: StationId | null
  /** Station the camera is visiting. */
  active: StationId | null
  carousel: boolean
}>()
const emit = defineEmits<{
  hover: [id: StationId | null]
  select: [id: StationId | null]
  enter: [id: StationId]
}>()

const track = ref<HTMLElement | null>(null)
const links = ref<HTMLElement[]>([])

function indexOf(id: StationId | null) {
  return Math.max(
    0,
    props.stations.findIndex((s) => s.id === id),
  )
}

function onKey(event: KeyboardEvent, index: number) {
  const n = props.stations.length
  let next = -1
  if (event.key === 'ArrowRight') next = (index + 1) % n
  else if (event.key === 'ArrowLeft') next = (index - 1 + n) % n
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = n - 1
  else if (event.key === 'Escape' && !props.carousel) {
    emit('select', null)
    return
  }
  if (next < 0) return
  event.preventDefault()
  links.value[next]?.focus()
  emit('select', props.stations[next]!.id)
}

function onClick(event: MouseEvent, id: StationId) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  emit('enter', id)
}

// ---- Carousel: the centred card is the active station.
let settle = 0
function onScroll() {
  if (!props.carousel || !track.value) return
  clearTimeout(settle)
  settle = window.setTimeout(() => {
    const el = track.value
    if (!el) return
    const width = el.clientWidth
    const index = Math.round(el.scrollLeft / Math.max(1, (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? width))
    const id = props.stations[Math.min(props.stations.length - 1, Math.max(0, index))]?.id
    if (id && id !== props.active) emit('select', id)
  }, 90)
}

function scrollTo(id: StationId | null, smooth = true) {
  const el = track.value
  const card = el?.children[indexOf(id)] as HTMLElement | undefined
  if (!el || !card) return
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: smooth && !reduce ? 'smooth' : 'auto' })
}

function step(delta: number) {
  const n = props.stations.length
  const id = props.stations[(indexOf(props.active) + delta + n) % n]!.id
  emit('select', id)
}

watch(
  () => [props.active, props.carousel] as const,
  ([id, carousel]) => carousel && nextTick(() => scrollTo(id)),
)
onMounted(() => props.carousel && nextTick(() => scrollTo(props.active, false)))
onBeforeUnmount(() => clearTimeout(settle))

defineExpose({ step })
</script>

<template>
  <nav class="stations" :class="carousel ? 'stations--carousel' : 'stations--ledger'" aria-label="Rooms">
    <ul ref="track" class="stations__track" @scroll.passive="onScroll">
      <li v-for="(station, index) in stations" :key="station.id" class="stations__item">
        <!-- custom: RouterLink would navigate before our click handler could fly the camera. -->
        <RouterLink v-slot="{ href }" :to="station.to" custom>
          <a
            :ref="
              (el) => {
                if (el) links[index] = el as HTMLElement
              }
            "
            :href="href"
            class="station entrance"
            :class="[`station--${station.id}`, { 'is-hot': hot === station.id, 'is-active': active === station.id }]"
            :aria-label="station.label"
            :aria-current="active === station.id && !carousel ? 'true' : undefined"
            @click="onClick($event, station.id)"
            @keydown="onKey($event, index)"
            @focus="emit('hover', station.id)"
            @blur="emit('hover', null)"
            @pointerenter="emit('hover', station.id)"
            @pointerleave="emit('hover', null)"
          >
            <span class="station__head">
              <span class="station__name">{{ station.name }}</span>
              <span v-if="station.live" class="station__live"
                ><span class="live-dot size-1.5 rounded-full bg-lose" aria-hidden="true" />Live</span
              >
            </span>
            <span class="station__line tabular">{{ station.line }}</span>
            <span class="station__detail tabular">{{ station.detail }}</span>
            <span class="station__foot">
              <span class="station__who">
                <LivePresence v-if="station.players.length" :user-ids="station.players" :max="3" size="sm" />
                <span class="truncate">{{ station.who }}</span>
              </span>
              <EnterMark />
            </span>
          </a>
        </RouterLink>
      </li>
    </ul>
    <div v-if="carousel" class="stations__pager">
      <button type="button" class="stations__arrow" aria-label="Previous room" @click="step(-1)"><ChevronLeft :size="22" /></button>
      <span class="stations__dots" aria-hidden="true">
        <span v-for="station in stations" :key="station.id" class="stations__dot" :class="{ 'is-on': active === station.id }" />
      </span>
      <button type="button" class="stations__arrow" aria-label="Next room" @click="step(1)"><ChevronRight :size="22" /></button>
    </div>
  </nav>
</template>

<style scoped>
.stations__track {
  list-style: none;
  margin: 0;
  padding: 0;
}
.station {
  --tint: var(--c-neon-pink);
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  height: 100%;
  padding: 0.95rem 1.1rem 0.9rem;
  color: var(--c-neon-ink);
  text-decoration: none;
  outline: none;
  transition:
    background-color 0.3s ease,
    border-color 0.3s ease,
    box-shadow 0.3s ease;
}
.station--blackjack {
  --tint: var(--c-neon-cyan);
}
.station--crazy {
  --tint: var(--c-neon-amber);
}
.station--poker {
  --tint: var(--c-neon-violet);
}
.station:focus-visible {
  outline: 2px solid var(--c-neon-ink);
  outline-offset: 2px;
}
.station__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
}
.station__name {
  font-family: var(--font-sans);
  font-size: 1.05rem;
  font-weight: 600;
  letter-spacing: 0.2em;
  line-height: 1.2;
  text-transform: uppercase;
  text-shadow:
    0 0 6px color-mix(in oklab, var(--tint) 85%, transparent),
    0 0 18px color-mix(in oklab, var(--tint) 50%, transparent);
}
.station__live {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-neon-pink);
}
.station__line {
  margin-top: 0.3rem;
  font-size: 0.9375rem;
  color: color-mix(in oklab, var(--tint) 45%, white);
}
.station__detail {
  font-size: 0.8125rem;
  color: color-mix(in oklab, var(--c-neon-ink) 62%, transparent);
}
.station__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: auto;
  padding-top: 0.7rem;
}
.station__who {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.8125rem;
  color: color-mix(in oklab, var(--c-neon-ink) 70%, transparent);
}

/* ── ledger (wide) ── */
.stations--ledger .stations__track {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
}
.stations--ledger .station {
  border: 1px solid color-mix(in oklab, var(--tint) 30%, transparent);
  border-radius: 6px;
  background: rgb(6 1 16 / 0.7);
}
.stations--ledger .station.is-hot,
.stations--ledger .station.is-active {
  border-color: var(--tint);
  box-shadow: 0 0 22px color-mix(in oklab, var(--tint) 35%, transparent);
}

/* ── carousel (narrow) ── */
.stations--carousel .stations__track {
  display: flex;
  gap: 0.75rem;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
  padding: 0 1rem;
  scroll-padding: 0 1rem;
}
.stations--carousel .stations__track::-webkit-scrollbar {
  display: none;
}
.stations--carousel .stations__item {
  flex: 0 0 calc(100% - 2.5rem);
  scroll-snap-align: center;
}
.stations--carousel .station {
  min-height: 132px;
  border: 1px solid color-mix(in oklab, var(--tint) 35%, transparent);
  border-radius: 8px;
  background: rgb(6 1 16 / 0.72);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.stations--carousel .station.is-active {
  border-color: var(--tint);
  box-shadow:
    0 0 24px color-mix(in oklab, var(--tint) 35%, transparent),
    inset 0 0 20px color-mix(in oklab, var(--tint) 12%, transparent);
}
.stations__pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  margin-top: 0.25rem;
}
.stations__arrow {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  color: var(--c-neon-ink);
}
.stations__arrow:focus-visible {
  outline: 2px solid var(--c-neon-ink);
}
.stations__dots {
  display: flex;
  gap: 0.5rem;
}
.stations__dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: color-mix(in oklab, var(--c-neon-ink) 30%, transparent);
  transition:
    background-color 0.3s ease,
    transform 0.3s ease;
}
.stations__dot.is-on {
  background: var(--c-neon-pink);
  box-shadow: 0 0 8px var(--c-neon-pink);
  transform: scale(1.35);
}
.station :deep(.enter) {
  color: var(--tint);
  border-color: color-mix(in oklab, var(--tint) 60%, transparent);
  background: rgb(6 1 16 / 0.5);
  box-shadow: 0 0 12px color-mix(in oklab, var(--tint) 30%, transparent);
}
.station:hover :deep(.enter),
.station:focus-visible :deep(.enter) {
  color: var(--c-nav-ink);
  background: var(--tint);
}
@media (prefers-reduced-motion: reduce) {
  .station,
  .stations__dot {
    transition: none;
  }
}
</style>
