<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import type { SfxName } from '@/audio'
import { tap } from './shell'

/**
 * HUD action: Hit, Stand, Deal, Spin...
 * - variant: primary (sunset), secondary (neon outline), danger (magenta), quiet (text)
 * - size: md (48px) | lg (56px); `round` makes the big circular Spin button
 * - hotkey: single key such as "h", "s", "Enter" or " " (space); shown on desktop
 * - sub: small second line, e.g. "100 chips"
 */
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger' | 'quiet'
    size?: 'md' | 'lg'
    round?: boolean
    disabled?: boolean
    hotkey?: string
    sub?: string
    sound?: SfxName | false
    type?: 'button' | 'submit'
  }>(),
  { variant: 'secondary', size: 'md', round: false, disabled: false, hotkey: undefined, sub: undefined, sound: 'ui-tap', type: 'button' },
)
const emit = defineEmits<{ click: [event: MouseEvent | KeyboardEvent] }>()

const variantClass = computed(
  () => ({ primary: 'btn-primary', secondary: 'btn-ghost', danger: 'btn-danger', quiet: 'btn-quiet' })[props.variant],
)
const keyLabel = computed(() => {
  if (!props.hotkey) return ''
  if (props.hotkey === ' ') return 'Space'
  return props.hotkey.length === 1 ? props.hotkey.toUpperCase() : props.hotkey
})

function fire(event: MouseEvent | KeyboardEvent) {
  if (props.disabled) return
  if (props.sound) tap(props.sound)
  emit('click', event)
}

function onKey(event: KeyboardEvent) {
  if (!props.hotkey || props.disabled || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
  if (props.hotkey === ' ' && target?.closest('button, a')) return
  if (event.key.toLowerCase() !== props.hotkey.toLowerCase()) return
  event.preventDefault()
  fire(event)
}
onMounted(() => props.hotkey && window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <button
    :type="type"
    class="btn action-btn"
    :class="[variantClass, `action-btn--${size}`, { 'action-btn--round': round }]"
    :disabled="disabled"
    :aria-keyshortcuts="hotkey ? keyLabel : undefined"
    @click="fire"
  >
    <slot name="icon" />
    <span class="action-btn__text">
      <span class="action-btn__label"><slot /></span>
      <span v-if="sub" class="action-btn__sub tabular">{{ sub }}</span>
    </span>
    <kbd v-if="hotkey" class="action-btn__key" aria-hidden="true">{{ keyLabel }}</kbd>
  </button>
</template>

<style scoped>
.action-btn {
  min-height: 48px;
  padding-inline: 0.75rem;
  font-size: 1rem;
}
@media (min-width: 768px) {
  .action-btn {
    padding-inline: 1.25rem;
  }
}
.action-btn--lg {
  min-height: 56px;
  padding-inline: 1.75rem;
  font-size: 1.0625rem;
}
.action-btn__text {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.1;
}
.action-btn__sub {
  margin-top: 2px;
  white-space: nowrap;
  font-size: 0.75rem;
  font-weight: 500;
  opacity: 0.78;
}
.action-btn__key {
  display: none;
  min-width: 1.35rem;
  padding: 1px 5px;
  border-radius: 3px;
  border: 1px solid currentColor;
  font: 600 0.6875rem/1.2 var(--font-sans);
  opacity: 0.5;
}
@media (hover: hover) and (min-width: 1024px) {
  .action-btn__key {
    display: inline-block;
  }
}

.action-btn--round {
  flex: none !important;
  width: 84px;
  height: 84px;
  min-height: 0;
  padding: 0;
  border-radius: 999px;
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 700;
  font-style: italic;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  box-shadow:
    0 0 0 4px var(--c-base),
    0 0 0 5px var(--c-accent-lo),
    inset 0 2px 0 rgb(255 255 255 / 0.45),
    inset 0 -3px 0 rgb(0 0 0 / 0.25),
    0 14px 30px -10px rgb(0 0 0 / 0.8);
}
.action-btn--round .action-btn__key {
  position: absolute;
  bottom: -1.6rem;
  color: var(--c-muted);
}
</style>
