<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useSlots } from 'vue'
import { BookOpen, ChevronLeft, MessagesSquare } from '@lucide/vue'
import ProfileButton from '@/components/ProfileButton.vue'
import WalletPill from '@/components/WalletPill.vue'
import { usePresenceStore } from '@/stores/presence'
import SlideOver from './SlideOver.vue'
import MusicToggle from './MusicToggle.vue'
import SoundToggle from './SoundToggle.vue'
import { installAudioUnlock, shell, tap } from './shell'

/**
 * Full-viewport game frame. The 3D stage fills it; HUD plates float above.
 *
 *  ┌ back · title · #info ············· #status · rules · sound · balance · chat ┐
 *  │                                                                           │
 *  │  #overlay               #banner (aria-live)                               │
 *  │                                                                           │
 *  └──────────────────────── #actions (chips + buttons) ──────────────────────┘
 *
 * Emits `insets` ({ top, bottom } in px, also set as --hud-top / --hud-bottom) so a
 * scene can keep its subject clear of the HUD.
 */
const props = withDefaults(
  defineProps<{
    title: string
    /** Where the back button goes (shown below 1024px, where the rail is hidden). */
    backTo?: string
    /** Heading of the #drawer panel and label of the button that opens it. */
    drawerTitle?: string
    /** The game has a music track, so it gets its own switch. */
    music?: boolean
  }>(),
  { backTo: '/', drawerTitle: 'Rules', music: false },
)
const drawer = defineModel<boolean>('drawer', { default: false })
const emit = defineEmits<{ insets: [value: { top: number; bottom: number }] }>()
const slots = useSlots()
const presence = usePresenceStore()

const root = ref<HTMLElement | null>(null)
const top = ref<HTMLElement | null>(null)
const bottom = ref<HTMLElement | null>(null)
const insets = ref({ top: 0, bottom: 0 })
let observer: ResizeObserver | undefined

function measure() {
  if (!root.value) return
  const box = root.value.getBoundingClientRect()
  const t = top.value ? top.value.getBoundingClientRect().bottom - box.top : 0
  const b = bottom.value ? box.bottom - bottom.value.getBoundingClientRect().top : 0
  const next = { top: Math.round(t), bottom: Math.round(b) }
  if (next.top !== insets.value.top || next.bottom !== insets.value.bottom) {
    insets.value = next
    emit('insets', next)
  }
}

onMounted(() => {
  shell.gameShells += 1
  installAudioUnlock()
  observer = new ResizeObserver(measure)
  for (const el of [root.value, top.value, bottom.value]) if (el) observer.observe(el)
  measure()
})
onBeforeUnmount(() => {
  shell.gameShells -= 1
  observer?.disconnect()
})

function openDrawer() {
  drawer.value = true
  tap()
}
function toggleSocial() {
  shell.socialOpen = !shell.socialOpen
  tap()
}
defineExpose({ openDrawer, insets })
</script>

<template>
  <div ref="root" class="game-shell" :style="{ '--hud-top': `${insets.top}px`, '--hud-bottom': `${insets.bottom}px` }">
    <div class="game-shell__stage">
      <slot name="stage" />
    </div>
    <div class="game-shell__scrim game-shell__scrim--top" aria-hidden="true" />

    <header ref="top" class="game-shell__top">
      <RouterLink :to="props.backTo" class="game-shell__back hud-icon-btn hud-plate" aria-label="Back to lobby">
        <ChevronLeft :size="22" />
      </RouterLink>
      <h1 class="game-shell__title">{{ title }}</h1>
      <div class="game-shell__row2">
        <div v-if="slots.info" class="game-shell__info hud-plate">
          <slot name="info" />
        </div>
        <span class="game-shell__spacer" aria-hidden="true" />
        <div v-if="slots.status" class="game-shell__status hud-plate">
          <slot name="status" />
        </div>
        <div class="game-shell__tools">
          <button
            v-if="slots.drawer"
            type="button"
            class="hud-icon-btn hud-plate"
            :aria-expanded="drawer"
            aria-haspopup="dialog"
            :aria-label="drawerTitle"
            :title="drawerTitle"
            @click="openDrawer"
          >
            <BookOpen :size="19" />
          </button>
          <MusicToggle v-if="props.music" />
          <SoundToggle />
        </div>
      </div>
      <div class="game-shell__controls">
        <WalletPill plate />
        <button
          type="button"
          class="hud-icon-btn hud-plate relative"
          :aria-expanded="shell.socialOpen"
          aria-haspopup="dialog"
          :aria-label="`Chat and activity, ${presence.onlineUsers.length} online`"
          title="Chat and activity"
          @click="toggleSocial"
        >
          <MessagesSquare :size="19" />
          <span
            class="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[0.6875rem] font-semibold text-on-accent tabular"
            aria-hidden="true"
          >
            {{ presence.onlineUsers.length }}
          </span>
        </button>
        <ProfileButton plate />
      </div>
    </header>

    <!-- Persistent readouts beside the subject, in the free band between the bars. -->
    <div v-if="slots.overlay" class="game-shell__overlay">
      <slot name="overlay" />
    </div>

    <div class="game-shell__banner" aria-live="polite" aria-atomic="true">
      <slot name="banner" />
    </div>

    <footer v-if="slots.actions" ref="bottom" class="game-shell__actions">
      <div class="game-shell__actions-inner">
        <slot name="actions" />
      </div>
    </footer>

    <SlideOver v-if="slots.drawer" v-model:open="drawer" :title="drawerTitle" :width="440">
      <div class="game-shell__drawer px-5 py-4">
        <slot name="drawer" />
      </div>
    </SlideOver>
  </div>
</template>

<style scoped>
.game-shell {
  position: relative;
  height: 100dvh;
  width: 100%;
  overflow: hidden;
  isolation: isolate;
  background: var(--c-stage);
  color: var(--c-overlay-ink);
}
.game-shell__stage {
  position: absolute;
  inset: 0;
  z-index: 0;
}
.game-shell__stage > :deep(*) {
  width: 100%;
  height: 100%;
}

.game-shell__scrim {
  position: absolute;
  inset-inline: 0;
  z-index: 1;
  pointer-events: none;
}
.game-shell__scrim--top {
  top: 0;
  height: calc(var(--hud-top) + 48px);
  background: linear-gradient(180deg, rgba(var(--c-scrim), 0.72), rgba(var(--c-scrim), 0.35) 60%, transparent);
}

/* ── top bar ──
 * Phone: [back][title ……][balance][chat]
 *        [info …………][status][rules][sound]
 * ≥768:  [back][title][info] ……… [status][rules][sound][balance][chat]
 */
.game-shell__top {
  position: absolute;
  inset: 0 0 auto 0;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.375rem;
  padding: max(0.75rem, env(safe-area-inset-top)) max(0.75rem, env(safe-area-inset-right)) 0 max(0.75rem, env(safe-area-inset-left));
  pointer-events: none;
}
.game-shell__top > * {
  pointer-events: auto;
}
.game-shell__back {
  order: 1;
}
.game-shell__title {
  order: 2;
  flex: 1 1 0;
  min-width: 0;
  margin: 0 0 0 0.25rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-display);
  font-weight: 500;
  font-size: 1.5rem;
  line-height: 1.1;
  letter-spacing: -0.015em;
  color: var(--c-overlay-ink);
  text-shadow:
    0 1px 2px rgb(0 0 0 / 0.9),
    0 0 18px rgb(0 0 0 / 0.7);
  pointer-events: none;
}
.game-shell__controls {
  order: 3;
}
.game-shell__row2 {
  order: 4;
  flex: 1 1 100%;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}
.game-shell__info,
.game-shell__status {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.game-shell__info {
  order: 5;
  flex: 0 1 auto;
  min-width: 0;
  padding: 0.4rem 0.75rem;
  font-size: 0.875rem;
  line-height: 1.35;
}
.game-shell__spacer {
  order: 6;
  flex: 1 1 0;
}
.game-shell__status {
  order: 7;
  /* Timers and turn state must stay readable: on a phone the info plate gives way. */
  flex: none;
  padding: 0.4rem 0.75rem;
  font-size: 0.875rem;
  line-height: 1.35;
}
.game-shell__tools {
  order: 8;
  flex: none;
}
.game-shell__tools,
.game-shell__controls {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}
.game-shell__info:empty,
.game-shell__status:empty {
  display: none;
}

/* Back, title, balance, chat and profile share one row on a phone. */
@media (max-width: 439px) {
  .game-shell__title {
    margin-left: 0;
    font-size: 1.2rem;
  }
}

@media (min-width: 768px) {
  .game-shell__top {
    flex-wrap: nowrap;
    gap: 0.5rem;
    padding-top: max(1rem, env(safe-area-inset-top));
    padding-inline: max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right));
  }
  .game-shell__row2 {
    display: contents;
  }
  .game-shell__info,
  .game-shell__status {
    white-space: normal;
  }
  .game-shell__status {
    flex: 0 1 auto;
    min-width: 0;
  }
  .game-shell__title {
    flex: 0 1 auto;
    font-size: 1.875rem;
    margin-right: 0.5rem;
  }
  .game-shell__info {
    order: 3;
  }
  .game-shell__spacer {
    order: 4;
  }
  .game-shell__status {
    order: 5;
  }
  .game-shell__tools {
    order: 6;
  }
  .game-shell__controls {
    order: 7;
  }
}
@media (min-width: 1024px) {
  .game-shell__back {
    display: none;
  }
}

/* ── overlay: sized so its content can use cqw / cqh and aspect queries ── */
.game-shell__overlay {
  position: absolute;
  inset: var(--hud-top) 0 var(--hud-bottom) 0;
  z-index: 2;
  container-type: size;
  pointer-events: none;
}

/* ── banner ── */
.game-shell__banner {
  position: absolute;
  inset: var(--hud-top) 0 var(--hud-bottom) 0;
  z-index: 4;
  display: grid;
  place-items: center;
  padding: 1rem;
  pointer-events: none;
}

/* ── bottom bar ── */
.game-shell__actions {
  position: absolute;
  inset: auto 0 0 0;
  z-index: 3;
  padding: 2.25rem max(0.75rem, env(safe-area-inset-right)) max(0.75rem, env(safe-area-inset-bottom))
    max(0.75rem, env(safe-area-inset-left));
  background: linear-gradient(0deg, rgba(var(--c-scrim), 0.95), rgba(var(--c-scrim), 0.88) calc(100% - 2.25rem), transparent);
  /* The fade above the controls lies over the scene: clicks there belong to it. */
  pointer-events: none;
}
.game-shell__actions-inner > * {
  pointer-events: auto;
}
.game-shell__actions-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.75rem 1.5rem;
  max-width: 1040px;
  margin-inline: auto;
}
@media (min-width: 768px) {
  .game-shell__actions {
    padding-bottom: max(1.25rem, env(safe-area-inset-bottom));
  }
}

/* Default typography for rules / paytables passed into #drawer. */
.game-shell__drawer {
  color: var(--c-ink);
  font-size: 0.9375rem;
}
.game-shell__drawer :deep(h3) {
  margin: 1.25rem 0 0.4rem;
  font-family: var(--font-display);
  font-style: italic;
  font-weight: 500;
  font-size: 1.2rem;
  color: var(--c-accent);
}
.game-shell__drawer :deep(h3:first-child) {
  margin-top: 0;
}
.game-shell__drawer :deep(p),
.game-shell__drawer :deep(li) {
  color: var(--c-muted);
  line-height: 1.55;
}
.game-shell__drawer :deep(ul) {
  padding-left: 1.1rem;
  list-style: disc;
}
.game-shell__drawer :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.game-shell__drawer :deep(th),
.game-shell__drawer :deep(td) {
  padding: 0.45rem 0;
  border-bottom: 1px solid var(--c-line);
  text-align: left;
}
.game-shell__drawer :deep(th) {
  font-weight: 500;
  color: var(--c-muted);
}
.game-shell__drawer :deep(td:last-child),
.game-shell__drawer :deep(th:last-child) {
  text-align: right;
}
</style>
