<script setup lang="ts">
import { onMounted, ref } from 'vue'

/**
 * A room entrance in the lobby: one large link, art behind, facts in front.
 *
 * The art is a rendered still from `public/stills/<still>.webp|png` when one has been
 * dropped in (captured from the 3D rooms); otherwise the drawn composition in the
 * `art` slot. Pointer position is exposed to the art as `--mx` / `--my` (-1…1) for a
 * few pixels of parallax; reduced motion ignores it.
 */
const props = withDefaults(
  defineProps<{
    to: string
    still: 'crazy' | 'roulette' | 'slots' | 'blackjack' | 'poker'
    /** Accessible name; the visible text is decorative-heavy. */
    label: string
    shape?: 'rect' | 'arch'
    /** Where the facts sit, and therefore where the scrim falls. */
    scrim?: 'bottom' | 'left'
  }>(),
  { shape: 'rect', scrim: 'bottom' },
)

const stillSrc = ref<string | null>(null)

onMounted(async () => {
  stillSrc.value = await findStill(props.still)
})

let frame = 0
function onMove(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (event.pointerType !== 'mouse' || !el) return
  const rect = el.getBoundingClientRect()
  const mx = ((event.clientX - rect.left) / rect.width) * 2 - 1
  const my = ((event.clientY - rect.top) / rect.height) * 2 - 1
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    el.style.setProperty('--mx', mx.toFixed(3))
    el.style.setProperty('--my', my.toFixed(3))
  })
}
function onLeave(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement | null
  cancelAnimationFrame(frame)
  el?.style.setProperty('--mx', '0')
  el?.style.setProperty('--my', '0')
}
</script>

<script lang="ts">
/** One probe per still per page load; a missing file costs one failed image request. */
const probes = new Map<string, Promise<string | null>>()

function load(src: string) {
  return new Promise<boolean>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image.naturalWidth > 0)
    image.onerror = () => resolve(false)
    image.src = src
  })
}

export function findStill(name: string): Promise<string | null> {
  let probe = probes.get(name)
  if (!probe) {
    probe = (async () => {
      const base = `${import.meta.env.BASE_URL}stills/${name}`
      for (const ext of ['webp', 'png']) if (await load(`${base}.${ext}`)) return `${base}.${ext}`
      return null
    })()
    probes.set(name, probe)
  }
  return probe
}
</script>

<template>
  <RouterLink
    :to="to"
    class="entrance group"
    :class="[`entrance--${shape}`, `entrance--scrim-${scrim}`]"
    :aria-label="label"
    @pointermove="onMove"
    @pointerleave="onLeave"
  >
    <div class="entrance__art" aria-hidden="true">
      <img v-if="stillSrc" :src="stillSrc" alt="" class="entrance__still" decoding="async" />
      <slot v-else name="art" />
    </div>
    <div class="entrance__grain" aria-hidden="true" />
    <div class="entrance__scrim" aria-hidden="true" />
    <div class="entrance__body">
      <slot />
    </div>
    <span class="entrance__frame" aria-hidden="true" />
  </RouterLink>
</template>

<style scoped>
.entrance {
  --mx: 0;
  --my: 0;
  --r: 10px;
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  min-height: 100%;
  overflow: hidden;
  border-radius: var(--r);
  background: var(--c-card-back);
  color: var(--c-overlay-ink);
  container-type: inline-size;
  box-shadow:
    0 1px 0 rgb(255 255 255 / 0.04),
    0 30px 60px -34px rgb(0 0 0 / 0.95),
    0 0 0 1px rgb(0 0 0 / 0.6);
  transition:
    box-shadow 0.5s var(--ease-out-quint),
    transform 0.5s var(--ease-out-quint);
  -webkit-tap-highlight-color: transparent;
}
.entrance--arch {
  border-radius: 50% 50% var(--r) var(--r) / clamp(150px, 26%, 240px) clamp(150px, 26%, 240px) var(--r) var(--r);
}

.entrance__art {
  position: absolute;
  inset: 0;
  z-index: -3;
  transform: scale(1.001);
  transition:
    transform 1.4s var(--ease-out-quint),
    filter 0.8s ease;
  filter: brightness(0.94) saturate(0.96);
}
.entrance:hover .entrance__art,
.entrance:focus-visible .entrance__art {
  transform: scale(1.025);
  filter: brightness(1.06) saturate(1.04);
}
.entrance__still {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Film grain, drawn once by the browser from a tiny turbulence filter. */
.entrance__grain {
  position: absolute;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  opacity: 0.11;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.9 0'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E");
}

.entrance__scrim {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
}
.entrance--scrim-bottom .entrance__scrim {
  background: linear-gradient(
    0deg,
    rgb(var(--c-scrim) / 0.94) 0%,
    rgb(var(--c-scrim) / 0.82) 22%,
    rgb(var(--c-scrim) / 0.35) 46%,
    transparent 64%
  );
}
.entrance--scrim-left .entrance__scrim {
  background:
    linear-gradient(90deg, rgb(var(--c-scrim) / 0.92) 0%, rgb(var(--c-scrim) / 0.78) 30%, rgb(var(--c-scrim) / 0.3) 50%, transparent 64%),
    linear-gradient(0deg, rgb(var(--c-scrim) / 0.6), transparent 40%);
}
@container (max-width: 560px) {
  .entrance--scrim-left .entrance__scrim {
    background: linear-gradient(
      0deg,
      rgb(var(--c-scrim) / 0.95) 0%,
      rgb(var(--c-scrim) / 0.85) 34%,
      rgb(var(--c-scrim) / 0.3) 52%,
      transparent 64%
    );
  }
}

.entrance__body {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: flex-end;
  padding: clamp(1.125rem, 4cqw, 2rem);
}

/* Brass frame: a hairline at the edge and a second one inset, like a door casing. */
.entrance__frame {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 30%, transparent),
    inset 0 1px 0 color-mix(in oklab, var(--c-accent-hi) 40%, transparent);
  transition: box-shadow 0.4s ease;
}
.entrance__frame::after {
  content: '';
  position: absolute;
  inset: 7px;
  border-radius: inherit;
  border: 1px solid color-mix(in oklab, var(--c-accent) 0%, transparent);
  transition: border-color 0.5s ease;
}
.entrance:hover .entrance__frame,
.entrance:focus-visible .entrance__frame {
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--c-accent) 75%, transparent),
    inset 0 1px 0 var(--c-accent-hi);
}
.entrance:hover .entrance__frame::after,
.entrance:focus-visible .entrance__frame::after {
  border-color: color-mix(in oklab, var(--c-accent) 38%, transparent);
}
.entrance:focus-visible {
  outline: 2px solid var(--c-focus);
  outline-offset: 3px;
}
.entrance:active {
  transform: scale(0.995);
}

@media (prefers-reduced-motion: reduce) {
  .entrance__art,
  .entrance:hover .entrance__art,
  .entrance:focus-visible .entrance__art {
    transform: none;
  }
}
</style>
