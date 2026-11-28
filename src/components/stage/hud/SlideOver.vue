<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { X } from '@lucide/vue'

/**
 * Modal side panel: a bottom sheet under 768px, a right-hand panel above.
 * Esc closes, Tab stays inside, focus returns to whatever opened it.
 */
const props = withDefaults(defineProps<{ title: string; width?: number }>(), { width: 400 })
const open = defineModel<boolean>('open', { default: false })
const panel = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const titleId = useId()
let opener: HTMLElement | null = null

function close() {
  open.value = false
}

function onKey(event: KeyboardEvent) {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.stopPropagation()
    close()
    return
  }
  if (event.key !== 'Tab' || !panel.value) return
  const focusable = [...panel.value.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((el) => el.offsetParent !== null)
  if (!focusable.length) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(open, async (value) => {
  if (value) {
    opener = document.activeElement as HTMLElement | null
    document.addEventListener('keydown', onKey, true)
    await nextTick()
    closeButton.value?.focus({ preventScroll: true })
  } else {
    document.removeEventListener('keydown', onKey, true)
    opener?.focus?.({ preventScroll: true })
    opener = null
  }
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="slide-over">
      <div v-if="open" class="slide-over fixed inset-0 z-[60]" :style="{ '--panel-w': `${props.width}px` }">
        <div class="slide-over__backdrop absolute inset-0" @click="close" />
        <section
          ref="panel"
          class="slide-over__panel absolute flex flex-col"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
        >
          <span class="slide-over__grip md:hidden" aria-hidden="true" />
          <header class="flex items-center gap-3 px-5 pb-3 pt-3 md:pt-5">
            <h2 :id="titleId" class="min-w-0 flex-1 truncate font-display text-[1.6rem] leading-tight font-medium">{{ title }}</h2>
            <slot name="header" />
            <button
              ref="closeButton"
              type="button"
              class="grid size-11 shrink-0 place-items-center rounded-md text-muted hover:text-ink"
              aria-label="Close"
              @click="close"
            >
              <X :size="20" />
            </button>
          </header>
          <div class="rule mx-5" />
          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <slot />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.slide-over__backdrop {
  background: rgba(var(--c-scrim), 0.6);
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
}
.slide-over__panel {
  inset: auto 0 0 0;
  max-height: min(86dvh, 720px);
  background:
    linear-gradient(180deg, rgb(255 255 255 / 0.03), transparent 120px),
    var(--c-surface);
  border-top: 1px solid var(--c-line-strong);
  border-radius: 14px 14px 0 0;
  padding-bottom: env(safe-area-inset-bottom);
  box-shadow: 0 -30px 60px -20px rgb(0 0 0 / 0.8);
}
.slide-over__grip {
  display: block;
  width: 40px;
  height: 4px;
  margin: 8px auto 0;
  border-radius: 99px;
  background: var(--c-line-strong);
}
@media (min-width: 768px) {
  .slide-over__panel {
    inset: 0 0 0 auto;
    width: min(var(--panel-w), 100vw);
    max-height: none;
    border-top: 0;
    border-left: 1px solid var(--c-line-strong);
    border-radius: 0;
    padding-bottom: 0;
    box-shadow: -30px 0 60px -20px rgb(0 0 0 / 0.8);
  }
}

.slide-over-enter-active,
.slide-over-leave-active {
  transition: opacity 0.28s ease;
}
.slide-over-enter-active .slide-over__panel,
.slide-over-leave-active .slide-over__panel {
  transition: transform 0.34s var(--ease-out-quint);
}
.slide-over-enter-from,
.slide-over-leave-to {
  opacity: 0;
}
.slide-over-enter-from .slide-over__panel,
.slide-over-leave-to .slide-over__panel {
  transform: translateY(100%);
}
@media (min-width: 768px) {
  .slide-over-enter-from .slide-over__panel,
  .slide-over-leave-to .slide-over__panel {
    transform: translateX(100%);
  }
}
</style>
