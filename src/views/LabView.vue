<script setup lang="ts">
/**
 * /lab — look development. The material study rendered through the full
 * pipeline. Dev builds add a tweakpane panel and stats.
 *
 * Query: ?tier=low|medium|high   ?t=<seconds> (frozen deterministic clock)
 *        ?clean (hide panel/stats)   ?nowebgl (test the fallback)
 */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import GameStage from '@/components/stage/GameStage.vue'
import type { GameScene, QualityTier, ToneMappingName } from '@/three/core/types'
import type { LabScene } from '@/three/look/labScene'
import type { Stage, StageStats } from '@/three/core/stage'

const route = useRoute()
const tierParam = computed(() => {
  const value = route.query.tier
  return value === 'low' || value === 'medium' || value === 'high' ? (value as QualityTier) : undefined
})
const frozenTime = computed(() => {
  const value = Number(route.query.t)
  return route.query.t !== undefined && Number.isFinite(value) ? value : null
})
const tools = import.meta.env.DEV && route.query.clean === undefined && frozenTime.value === null

const factory = () => import('@/three/look/labScene').then((m) => m.createLabScene)
const stageRef = ref<InstanceType<typeof GameStage> | null>(null)
const lab = shallowRef<LabScene | null>(null)
const stats = ref<StageStats | null>(null)
const pipeline = ref('')
const labels: Record<string, string> = {
  glass: 'Smoked glass, chrome',
  felt: 'Felt, leather, brass',
  lacquer: 'Piano lacquer',
  brass: 'Brushed brass',
}

let statsTimer: number | undefined
let pane: { dispose(): void } | null = null

function currentStage(): Stage | null {
  return (stageRef.value?.stage as Stage | null | undefined) ?? null
}

async function onReady(scene: GameScene) {
  lab.value = scene as LabScene
  const stage = currentStage()
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__lab = { stage, scene }
  if (!tools || !stage) return
  statsTimer = window.setInterval(() => {
    stats.value = { ...stage.stats }
    pipeline.value = stage.post?.description ?? ''
  }, 500)
  await buildPane(stage, scene as LabScene)
}

interface Binding {
  on(event: 'change', handler: (event: { value: unknown }) => void): Binding
}
interface Folder {
  addBinding(target: object, key: string, options?: Record<string, unknown>): Binding
  addButton(options: { title: string }): { on(event: 'click', handler: () => void): void }
  addFolder(options: { title: string; expanded?: boolean }): Folder
}

async function buildPane(stage: Stage, scene: LabScene) {
  const { Pane } = await import('tweakpane')
  const root = new Pane({ title: 'Look', expanded: true }) as unknown as Folder & { dispose(): void; element: HTMLElement }
  pane = root
  root.element.parentElement?.classList.add('lab-pane')
  const post = scene.post
  const p = scene.params
  const refresh = () => scene.refresh()
  const look = {
    toneMapping: (post.toneMapping ?? stage.post?.toneMapping ?? 'agx') as ToneMappingName,
    dof: post.focusDistance !== undefined,
    focus: post.focusDistance ?? 4.7,
    tier: stage.tier,
  }

  const grade = root.addFolder({ title: 'Grade' })
  grade
    .addBinding(look, 'toneMapping', { options: { AgX: 'agx', 'ACES filmic': 'aces', Neutral: 'neutral' } })
    .on('change', ({ value }) => (post.toneMapping = value as ToneMappingName))
  grade.addBinding(post, 'exposure', { min: 0.3, max: 2.5, step: 0.01 })
  grade.addBinding(post, 'contrast', { min: 0.8, max: 1.4, step: 0.01 })
  grade.addBinding(post, 'saturation', { min: 0.5, max: 1.5, step: 0.01 })
  grade.addBinding(post, 'vignette', { min: 0, max: 1, step: 0.01 })
  grade.addBinding(post, 'grain', { min: 0, max: 0.15, step: 0.005 })

  const light = root.addFolder({ title: 'Light' })
  light.addBinding(p, 'environmentIntensity', { label: 'environment', min: 0, max: 3, step: 0.01 }).on('change', refresh)
  light.addBinding(p, 'keyIntensity', { label: 'key', min: 0, max: 300, step: 1 }).on('change', refresh)
  light.addBinding(p, 'rimIntensity', { label: 'rim', min: 0, max: 30, step: 0.1 }).on('change', refresh)
  light.addBinding(p, 'beam', { min: 0, max: 1, step: 0.01 }).on('change', refresh)
  light.addBinding(p, 'bulbs', { label: 'bulb chase', min: 0, max: 1, step: 0.01 }).on('change', refresh)

  const fx = root.addFolder({ title: 'Post', expanded: false })
  fx.addBinding(post, 'bloomIntensity', { label: 'bloom', min: 0, max: 3, step: 0.01 })
  fx.addBinding(post, 'bloomThreshold', { label: 'threshold', min: 0, max: 4, step: 0.01 })
  fx.addBinding(post, 'bloomRadius', { label: 'radius', min: 0, max: 1, step: 0.01 })
  fx.addBinding(post, 'aoIntensity', { label: 'AO', min: 0, max: 8, step: 0.05 })
  fx.addBinding(post, 'aoRadius', { label: 'AO radius', min: 0.05, max: 3, step: 0.01 })
  fx.addBinding(look, 'dof', { label: 'depth of field' }).on('change', ({ value }) => (post.focusDistance = value ? look.focus : undefined))
  fx.addBinding(look, 'focus', { min: 1, max: 12, step: 0.05 }).on(
    'change',
    ({ value }) => look.dof && (post.focusDistance = value as number),
  )
  fx.addBinding(post, 'focusRange', { label: 'focus range', min: 0.1, max: 6, step: 0.05 })
  fx.addBinding(post, 'bokehScale', { label: 'bokeh', min: 0, max: 5, step: 0.05 })

  const floor = root.addFolder({ title: 'Floor', expanded: false })
  floor.addBinding(p, 'floorMirror', { label: 'mirror', min: 0, max: 2, step: 0.01 }).on('change', refresh)
  floor.addBinding(p, 'floorBlur', { label: 'blur', min: 0, max: 1, step: 0.01 }).on('change', refresh)

  const run = root.addFolder({ title: 'Stage' })
  run
    .addBinding(look, 'tier', { options: { High: 'high', Medium: 'medium', Low: 'low' } })
    .on('change', ({ value }) => stage.setQuality(value as QualityTier))
  run.addBinding(p, 'bursts').on('change', refresh)
  run.addBinding(p, 'labels').on('change', refresh)
  run.addButton({ title: 'Coin burst' }).on('click', () => scene.burst('coins'))
  run.addButton({ title: 'Confetti' }).on('click', () => scene.burst('confetti'))
  run.addButton({ title: 'Lose context (test)' }).on('click', async () => (await import('@/three/core/renderer')).simulateContextLoss(800))
}

onBeforeUnmount(() => {
  window.clearInterval(statsTimer)
  pane?.dispose()
  if (import.meta.env.DEV) delete (window as unknown as Record<string, unknown>).__lab
})
</script>

<template>
  <div class="lab relative h-dvh w-full overflow-hidden">
    <h1 class="sr-only">Look lab</h1>
    <GameStage ref="stageRef" :factory="factory" :tier="tierParam" :frozen-time="frozenTime" label="Loading the look lab" @ready="onReady">
      <template #fallback>
        <div class="grid h-full place-items-center p-8 text-center text-muted">
          <p class="font-display text-xl">This device cannot show the 3D lab (WebGL2 is unavailable).</p>
        </div>
      </template>
      <template #anchor="{ anchor }">
        <span class="lab-label font-display">{{ labels[anchor.id] }}</span>
      </template>
    </GameStage>

    <aside v-if="tools && stats" class="lab-stats tabular" aria-label="Renderer stats">
      <div>
        <b>{{ stats.fps }}</b> fps<span v-if="!stats.awake"> (idle)</span>
      </div>
      <div>{{ stats.drawCalls }} draw calls</div>
      <div>{{ (stats.triangles / 1000).toFixed(0) }}k triangles</div>
      <div>{{ stats.frameMs.toFixed(1) }} ms cpu</div>
      <div>{{ stats.tier }} · ×{{ stats.pixelRatio }} · {{ stats.width }}×{{ stats.height }}</div>
      <div>{{ stats.geometries }} geo · {{ stats.textures }} tex · {{ stats.programs }} prog</div>
      <div class="lab-stats__pipe">{{ pipeline }}</div>
    </aside>
  </div>
</template>

<style scoped>
.lab {
  background: #020202;
}
.lab-label {
  display: block;
  margin-top: 0.25rem;
  font-size: 0.95rem;
  font-style: italic;
  color: color-mix(in srgb, var(--c-accent, #ff6ab5) 70%, #ffffff 0%);
  opacity: 0.72;
  text-shadow: 0 1px 12px rgb(0 0 0 / 0.9);
}
.lab-stats {
  position: absolute;
  left: 16px;
  top: 16px;
  padding: 10px 12px;
  font:
    11px/1.5 ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  color: rgb(255 255 255 / 0.75);
  background: rgb(0 0 0 / 0.55);
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 6px;
  pointer-events: none;
  backdrop-filter: blur(6px);
}
.lab-stats b {
  color: #fff;
}
.lab-stats__pipe {
  max-width: 260px;
  margin-top: 4px;
  color: rgb(255 255 255 / 0.45);
}
:global(.lab-pane) {
  top: 16px !important;
  right: 16px !important;
  width: 280px !important;
  z-index: 40;
}
</style>
