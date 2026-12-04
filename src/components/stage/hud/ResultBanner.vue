<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { tap } from './shell'
import type { ResultTier } from './types'

/**
 * Round result. Put it in GameShell's #banner slot (that wrapper is aria-live).
 * Mount it with v-if when the result is known; the amount counts up visually while
 * screen readers get the final sentence straight away.
 */
const props = withDefaults(
  defineProps<{
    tier: ResultTier
    /** Defaults per tier: "No win", "Push", "Win", "Big win", "Huge win". */
    title?: string
    /** Chips won (positive). Omit for lose/push. */
    amount?: number
    detail?: string
    /** Play win-small / win-big / win-huge / lose. Off by default; scenes usually own the sound. */
    sound?: boolean
    /** Click or Enter on the banner emits `dismiss`. */
    dismissible?: boolean
  }>(),
  { title: undefined, amount: undefined, detail: undefined, sound: false, dismissible: true },
)
const emit = defineEmits<{ dismiss: [] }>()

const defaults: Record<ResultTier, string> = { lose: 'No win', push: 'Push', small: 'Win', big: 'Big win', huge: 'Huge win' }
const heading = computed(() => props.title ?? defaults[props.tier])
const isWin = computed(() => ['small', 'big', 'huge'].includes(props.tier) && (props.amount ?? 0) > 0)
const format = (value: number) => Math.round(value).toLocaleString('en-US')
const announcement = computed(() => {
  const parts = [heading.value]
  if (isWin.value) parts.push(`You won ${format(props.amount!)} chips`)
  if (props.detail) parts.push(props.detail)
  return parts.join('. ')
})

const shown = ref(0)
let frame = 0
const reduce = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function countUp() {
  cancelAnimationFrame(frame)
  const target = props.amount ?? 0
  const duration = { lose: 0, push: 0, small: 450, big: 1300, huge: 2400 }[props.tier]
  if (!duration || reduce() || target <= 0) {
    shown.value = target
    return
  }
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    shown.value = target * (1 - Math.pow(1 - t, 3))
    if (t < 1) frame = requestAnimationFrame(step)
  }
  shown.value = 0
  frame = requestAnimationFrame(step)
}

watch(
  () => [props.amount, props.tier] as const,
  () => {
    countUp()
    if (props.sound) {
      const name = ({ lose: 'lose', push: 'ui-tap', small: 'win-small', big: 'win-big', huge: 'win-huge' } as const)[props.tier]
      tap(name)
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => cancelAnimationFrame(frame))

function dismiss() {
  if (props.dismissible) emit('dismiss')
}
</script>

<template>
  <Transition name="result" appear>
    <div
      class="result"
      :class="`result--${tier}`"
      :role="dismissible ? 'button' : undefined"
      :tabindex="dismissible ? 0 : undefined"
      :aria-label="dismissible ? `${announcement}. Dismiss` : undefined"
      @click="dismiss"
      @keydown.enter.prevent="dismiss"
      @keydown.space.prevent="dismiss"
    >
      <span class="sr-only">{{ announcement }}</span>

      <div v-if="tier === 'big' || tier === 'huge'" class="result__burst" aria-hidden="true">
        <span class="result__rays" />
      </div>

      <div class="result__body" aria-hidden="true">
        <p class="result__title">{{ heading }}</p>
        <p v-if="isWin" class="result__amount tabular">{{ format(shown) }}</p>
        <p v-if="detail" class="result__detail">{{ detail }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.result {
  position: relative;
  display: grid;
  place-items: center;
  pointer-events: auto;
  text-align: center;
  cursor: default;
  outline-offset: 4px;
}
.result[role='button'] {
  cursor: pointer;
}
.result__body {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.result__title {
  font-family: var(--font-display);
  font-style: italic;
  font-weight: 500;
  line-height: 1.05;
}
.result__amount {
  font-family: var(--font-display);
  font-weight: 700;
  line-height: 0.95;
  letter-spacing: -0.02em;
}
.result__detail {
  margin-top: 0.35rem;
  font-size: 0.875rem;
  color: var(--c-muted);
}

/* lose / push: a quiet plate */
.result--lose,
.result--push {
  padding: 0.75rem 1.5rem;
  background: var(--c-overlay);
  border: 1px solid var(--c-line);
  border-radius: 6px;
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
}
.result--lose .result__title,
.result--push .result__title {
  font-size: 1.5rem;
  color: var(--c-overlay-ink);
}

/* small: brass-capped plate */
.result--small {
  padding: 0.9rem 2rem 1rem;
  background: var(--c-overlay);
  border-block: 1px solid var(--c-accent);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
  box-shadow: 0 20px 40px -18px rgb(0 0 0 / 0.8);
}
.result--small .result__title {
  font-size: 1.25rem;
  color: var(--c-accent);
}
.result--small .result__amount {
  font-size: 2.75rem;
  color: var(--c-win);
}

/* big: sunburst behind a smoked medallion */
.result--big {
  width: min(88vw, 420px);
  aspect-ratio: 1.6;
}
.result--big .result__body {
  padding: 1.25rem 2.5rem 1.4rem;
  background: radial-gradient(closest-side, var(--c-overlay) 60%, transparent);
}
.result--big .result__title {
  font-size: 1.875rem;
  color: var(--c-accent-hi);
}
.result--big .result__amount {
  font-size: clamp(3rem, 14vw, 4.5rem);
  color: var(--c-gold);
  text-shadow:
    0 0 30px color-mix(in oklab, var(--c-gold) 35%, transparent),
    0 2px 0 rgb(0 0 0 / 0.6);
}

/* huge: a full-width band with double neon rules */
.result--huge {
  width: 100%;
  padding: 1.5rem 1rem 1.75rem;
  background:
    linear-gradient(90deg, transparent, rgb(0 0 0 / 0.55) 18%, rgb(0 0 0 / 0.55) 82%, transparent),
    linear-gradient(
      90deg,
      transparent,
      color-mix(in oklab, var(--c-danger) 85%, transparent) 25%,
      color-mix(in oklab, var(--c-danger) 85%, transparent) 75%,
      transparent
    );
  overflow: hidden;
}
.result--huge::before,
.result--huge::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  height: 5px;
  border-block: 1px solid var(--c-accent);
  mask-image: linear-gradient(90deg, transparent, black 20%, black 80%, transparent);
}
.result--huge::before {
  top: 0;
}
.result--huge::after {
  bottom: 0;
}
.result--huge .result__title {
  font-size: clamp(1.75rem, 6vw, 2.5rem);
  color: var(--c-accent-hi);
}
.result--huge .result__amount {
  font-size: clamp(3.5rem, 17vw, 6.5rem);
  background: linear-gradient(180deg, var(--c-banner-hi) 0%, var(--c-gold) 45%, var(--c-accent) 70%, var(--c-accent-hi) 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 3px 0 rgb(0 0 0 / 0.55));
}
.result--huge .result__detail {
  color: var(--c-ink);
}

.result__burst {
  position: absolute;
  inset: 50% auto auto 50%;
  width: 150%;
  aspect-ratio: 1;
  translate: -50% -50%;
  color: var(--c-accent);
  opacity: 0.45;
  mask-image: radial-gradient(closest-side, black 30%, transparent);
  animation: burst-spin 40s linear infinite;
  pointer-events: none;
}
.result--huge .result__burst {
  width: min(140vw, 900px);
  opacity: 0.35;
}
.result__rays {
  display: block;
  width: 100%;
  height: 100%;
  background: repeating-conic-gradient(currentColor 0 3deg, transparent 3deg 14deg);
}
@keyframes burst-spin {
  to {
    rotate: 360deg;
  }
}

.result-enter-active {
  transition:
    opacity 0.35s ease,
    transform 0.5s var(--ease-out-quint);
}
.result-leave-active {
  transition: opacity 0.25s ease;
}
.result-enter-from {
  opacity: 0;
  transform: scale(0.92);
}
.result-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .result__burst {
    animation: none;
  }
  .result-enter-from {
    transform: none;
  }
}
</style>
