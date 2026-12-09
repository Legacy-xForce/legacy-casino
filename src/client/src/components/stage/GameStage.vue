<script setup lang="ts">
/**
 * Hosts a 3D GameScene on the shared renderer and connects it to a store.
 *
 *   <GameStage
 *     :factory="() => import('@/three/games/slots').then((m) => m.createScene)"
 *     :channel="store.channel"
 *     :snapshot="store.snapshot"
 *     @cue="onCue"
 *     @pick="onPick"
 *   >
 *     <template #fallback>2D view</template>
 *     <template #anchor="{ anchor }">HTML pinned to a 3D point</template>
 *     <template #overlay="{ anchors }">HTML that needs several anchors at once</template>
 *   </GameStage>
 *
 * - Fills its (positioned) parent. The canvas is aria-hidden; controls and
 *   results stay in the DOM.
 * - Without WebGL2, or if loading fails, renders the fallback slot and
 *   attaches no presenter (the store's play() then resolves immediately).
 * - three.js is loaded lazily here, so importing this component costs nothing
 *   until it mounts.
 * - Respects prefers-reduced-motion (no camera parallax; events cross-fade to
 *   the synced result instead of animating).
 */
import { onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import type { StageChannel } from '@/shared/stage'
import type { Anchor, GameScene, GameSceneFactory, QualityTier } from '@/three/core/types'
import type { Stage } from '@/three/core/stage'
import { createDirector, type Director } from '@/three/core/director'
import { prefersReducedMotion, supportsWebGL2 } from '@/three/core/support'
import StageOverlay from './StageOverlay.vue'
import SunMark from '@/components/SunMark.vue'

const props = withDefaults(
  defineProps<{
    factory: () => Promise<GameSceneFactory<any, any>>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    channel?: StageChannel<any> | null
    snapshot?: unknown
    /** Force a quality tier (otherwise ?tier= > user setting > detected). */
    tier?: QualityTier
    /** Freeze the scene clock at this many seconds (deterministic screenshots). */
    frozenTime?: number | null
    /** Accessible name for the loading indicator. */
    label?: string
  }>(),
  { channel: null, snapshot: undefined, tier: undefined, frozenTime: null, label: 'Loading the room' },
)

const emit = defineEmits<{
  cue: [cue: { type: string; [key: string]: unknown }]
  pick: [pickId: string]
  ready: [scene: GameScene]
  error: [error: unknown]
}>()

defineSlots<{
  fallback?(): unknown
  anchor?(props: { anchor: Anchor }): unknown
  overlay?(props: { anchors: readonly Anchor[] }): unknown
}>()

type Mode = 'loading' | 'ready' | 'fallback'
const mode = ref<Mode>(supportsWebGL2() ? 'loading' : 'fallback')
const progress = ref(0)
const anchors = shallowRef<Anchor[]>([])
const fading = ref(false)
const contextLost = ref(false)
const hovering = ref(false)
const host = ref<HTMLDivElement | null>(null)
const stage = shallowRef<Stage | null>(null)
let director: Director | null = null
let currentScene: GameScene | null = null
let reducedMotion = prefersReducedMotion()
let motionQuery: MediaQueryList | null = null
let unmounted = false

/** Unwrap Vue proxies all the way down so scenes read plain data. */
function plain<T>(value: T): T {
  const raw = toRaw(value) as unknown
  if (Array.isArray(raw)) return raw.map(plain) as T
  if (raw && typeof raw === 'object' && Object.getPrototypeOf(raw) === Object.prototype) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(raw)) out[key] = plain(item)
    return out as T
  }
  return raw as T
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function crossFade(swap: () => void) {
  fading.value = true
  await wait(170)
  swap()
  stage.value?.loop.invalidate()
  await wait(40)
  fading.value = false
  await wait(170)
}

function attachDirector(scene: GameScene | null) {
  director?.dispose()
  director = null
  currentScene = scene
  if (!scene || !stage.value) return
  const current = stage.value
  director = createDirector({
    channel: props.channel,
    scene,
    getSnapshot: () => (props.snapshot === undefined ? undefined : plain(props.snapshot)),
    keepAwake: () => current.loop.keepAwake(),
    reducedMotion: () => reducedMotion,
    crossFade,
  })
  contextLost.value = false
  mode.value = 'ready'
  // scripts/validate.mjs reads the budgets and memory counters from here.
  if (import.meta.env.DEV) (window as unknown as { __stage?: unknown }).__stage = current
  emit('ready', scene)
}

function fallBack(error: unknown) {
  if (unmounted) return
  console.error('[GameStage] falling back to 2D', error)
  director?.dispose()
  director = null
  stage.value?.dispose()
  stage.value = null
  mode.value = 'fallback'
  emit('error', error)
}

async function boot() {
  if (mode.value === 'fallback' || !host.value) return
  try {
    const { Stage } = await import('@/three/core/stage')
    if (unmounted || !host.value) return
    const instance = new Stage({
      host: host.value,
      factory: props.factory,
      reducedMotion,
      frozenTime: props.frozenTime,
      tier: props.tier,
      onProgress: (fraction) => (progress.value = fraction),
      onAnchors: (next) => (anchors.value = next),
      onCue: (cue) => emit('cue', cue),
      onScene: attachDirector,
      onError: fallBack,
      onContextLost: () => (contextLost.value = true),
    })
    stage.value = instance
    await instance.start()
  } catch (error) {
    fallBack(error)
  }
}

watch(
  () => props.snapshot,
  () => director?.snapshotChanged(),
  { deep: true },
)
watch(
  () => props.channel,
  () => attachDirector(currentScene),
)
watch(
  () => props.tier,
  (tier) => tier && stage.value?.setQuality(tier),
)

function onMotionChange(event: MediaQueryListEvent) {
  reducedMotion = event.matches
  stage.value?.setReducedMotion(reducedMotion)
  if (reducedMotion) director?.sync()
}

// ---- Picking: a tap is a short press that barely moves.
let down: { x: number; y: number; t: number } | null = null
let lastHover = 0
function onPointerDown(event: PointerEvent) {
  down = { x: event.clientX, y: event.clientY, t: performance.now() }
}
function onPointerUp(event: PointerEvent) {
  const start = down
  down = null
  if (!start || !stage.value) return
  const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y)
  if (moved > 8 || performance.now() - start.t > 500) return
  const id = stage.value.pickAt(event.clientX, event.clientY)
  if (id) emit('pick', id)
}
function onPointerMove(event: PointerEvent) {
  if (event.pointerType === 'touch' || !stage.value) return
  const now = performance.now()
  if (now - lastHover < 90) return
  lastHover = now
  hovering.value = !!stage.value.hitTest(event.clientX, event.clientY)
}

onMounted(() => {
  if (typeof matchMedia !== 'undefined') {
    motionQuery = matchMedia('(prefers-reduced-motion: reduce)')
    motionQuery.addEventListener('change', onMotionChange)
  }
  void boot()
})

onBeforeUnmount(() => {
  unmounted = true
  motionQuery?.removeEventListener('change', onMotionChange)
  director?.dispose()
  director = null
  if (import.meta.env.DEV) {
    const global = window as unknown as { __stage?: unknown }
    if (global.__stage === stage.value) delete global.__stage
  }
  stage.value?.dispose()
  stage.value = null
})

defineExpose({
  /** The running Stage (lab and debugging). */
  stage,
  /** Force a sync from the current snapshot. */
  sync: () => director?.sync(),
})
</script>

<template>
  <div class="game-stage absolute inset-0 overflow-hidden">
    <slot v-if="mode === 'fallback'" name="fallback" />
    <template v-else>
      <div
        ref="host"
        class="game-stage__canvas absolute inset-0"
        :class="{ 'is-fading': fading, 'is-ready': mode === 'ready', 'is-hovering': hovering }"
        aria-hidden="true"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointermove="onPointerMove"
      />
      <StageOverlay v-if="mode === 'ready'" :anchors="anchors">
        <template #anchor="{ anchor }">
          <slot name="anchor" :anchor="anchor" />
        </template>
      </StageOverlay>
      <slot v-if="mode === 'ready'" name="overlay" :anchors="anchors" />
      <Transition name="stage-loader">
        <div
          v-if="mode === 'loading' || contextLost"
          class="game-stage__loader absolute inset-0 z-2 grid place-items-center"
          role="progressbar"
          :aria-label="label"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(progress * 100)"
        >
          <div class="flex flex-col items-center gap-5">
            <SunMark class="game-stage__mark" />
            <div class="game-stage__bar">
              <div class="game-stage__fill" :style="{ transform: `scaleX(${Math.max(0.04, progress)})` }" />
            </div>
          </div>
        </div>
      </Transition>
    </template>
  </div>
</template>

<style scoped>
.game-stage {
  background: radial-gradient(120% 90% at 50% 35%, var(--c-stage-sky) 0%, var(--c-stage-dusk) 60%, var(--c-stage) 100%);
  isolation: isolate;
}
.game-stage__canvas {
  opacity: 0;
  transition: opacity 420ms ease;
}
.game-stage__canvas.is-ready {
  opacity: 1;
}
.game-stage__canvas.is-ready.is-fading {
  opacity: 0;
  transition-duration: 160ms;
}
.game-stage__canvas.is-hovering {
  cursor: pointer;
}
.game-stage__loader {
  color: var(--c-accent);
  pointer-events: none;
}
.game-stage__mark {
  width: 64px;
  height: 38px;
}
.game-stage__bar {
  width: 148px;
  height: 1px;
  background: color-mix(in srgb, currentColor 18%, transparent);
  overflow: hidden;
}
.game-stage__fill {
  height: 100%;
  background: var(--g-neon, currentColor);
  transform-origin: left center;
  transition: transform 240ms ease-out;
}
.stage-loader-leave-active {
  transition: opacity 420ms ease;
}
.stage-loader-enter-active {
  transition: opacity 200ms ease;
}
.stage-loader-enter-from,
.stage-loader-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .game-stage__canvas,
  .game-stage__fill,
  .stage-loader-leave-active {
    transition-duration: 1ms;
  }
  .game-stage__canvas.is-ready.is-fading {
    transition-duration: 160ms;
  }
}
</style>
