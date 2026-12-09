<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import RoomArt from './art/RoomArt.vue'
import LivePresence from './LivePresence.vue'

type Room = 'slots' | 'blackjack' | 'poker' | 'crazy'

/**
 * Lobby entry to a game room: a large picture of the room with its name.
 * Uses public/stills/<room>.webp or .png when present, else the drawn art.
 */
const props = withDefaults(defineProps<{ to: string; title: string; room: Room; line?: string; userIds?: string[]; live?: boolean }>(), {
  line: '',
  userIds: () => [],
  live: false,
})

const still = ref<string | null>(null)
const cache = (globalThis as { __lcStills?: Map<Room, Promise<string | null>> }).__lcStills ?? new Map()
;(globalThis as { __lcStills?: Map<Room, Promise<string | null>> }).__lcStills = cache

function probe(url: string) {
  return new Promise<boolean>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalWidth > 0)
    img.onerror = () => resolve(false)
    img.src = url
  })
}
function findStill(room: Room) {
  if (!cache.has(room)) {
    const base = `${import.meta.env.BASE_URL}stills/${room}`
    cache.set(room, (async () => ((await probe(`${base}.webp`)) ? `${base}.webp` : (await probe(`${base}.png`)) ? `${base}.png` : null))())
  }
  return cache.get(room)!
}
onMounted(async () => {
  still.value = await findStill(props.room)
})
</script>

<template>
  <RouterLink :to="to" class="room group">
    <div class="room__picture" aria-hidden="true">
      <img v-if="still" :src="still" alt="" class="h-full w-full object-cover" decoding="async" />
      <RoomArt v-else :room="room" />
    </div>
    <div class="room__shade" aria-hidden="true" />
    <div class="room__frame" aria-hidden="true" />

    <div class="room__caption">
      <div class="min-w-0">
        <h3 class="room__title">{{ title }}</h3>
        <p v-if="line" class="room__line">
          <span v-if="live" class="live-dot mr-1.5 inline-block size-1.5 translate-y-[-2px] rounded-full bg-lose" aria-hidden="true" />{{
            line
          }}
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-3">
        <LivePresence v-if="userIds.length" :user-ids="userIds" :max="3" class="hidden sm:flex" />
        <span class="room__go" aria-hidden="true"><ArrowRight :size="18" /></span>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.room {
  position: relative;
  display: block;
  overflow: hidden;
  min-height: 15rem;
  border-radius: 4px;
  background: var(--c-entry);
  isolation: isolate;
  outline-offset: 3px;
}
.room__picture {
  position: absolute;
  inset: 0;
  transition:
    transform 1.2s var(--ease-out-quint),
    filter 0.6s ease;
  filter: saturate(0.92) brightness(0.92);
}
.room:hover .room__picture,
.room:focus-visible .room__picture {
  transform: scale(1.035);
  filter: saturate(1) brightness(1);
}
.room__shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 45%, rgb(0 0 0 / 0.55) 72%, rgb(0 0 0 / 0.88));
}
.room__frame {
  position: absolute;
  inset: 0;
  border: 1px solid rgb(214 178 110 / 0.18);
  border-radius: inherit;
  box-shadow: inset 0 0 0 4px rgb(0 0 0 / 0.35);
  transition: border-color 0.3s ease;
  pointer-events: none;
}
.room:hover .room__frame,
.room:focus-visible .room__frame {
  border-color: rgb(214 178 110 / 0.6);
}
.room__caption {
  position: absolute;
  inset: auto 0 0 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.25rem 1.25rem 1.1rem;
}
.room__title {
  font-family: var(--font-display);
  font-weight: 500;
  font-size: clamp(1.9rem, 3.2vw, 2.6rem);
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--c-entry-ink);
  text-shadow: 0 2px 12px rgb(0 0 0 / 0.6);
}
.room__line {
  margin-top: 0.45rem;
  font-size: 0.9375rem;
  color: var(--c-entry-muted);
}
.room__go {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  border: 1px solid rgb(214 178 110 / 0.45);
  color: var(--c-entry-brass-hi);
  background: rgb(0 0 0 / 0.35);
  transition:
    background-color 0.25s ease,
    color 0.25s ease,
    transform 0.35s var(--ease-out-quint);
}
.room:hover .room__go,
.room:focus-visible .room__go {
  background: var(--c-entry-brass);
  color: var(--c-entry-on-brass);
  transform: translateX(3px);
}
@media (prefers-reduced-motion: reduce) {
  .room__picture,
  .room:hover .room__picture {
    transform: none;
  }
}
</style>
