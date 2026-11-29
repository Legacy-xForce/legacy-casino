<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { quadTransform, type Quad } from '@/lib/quad'
import type { Anchor } from '@/three/core/types'
import { MONITOR_IDS, type MonitorId, type ScreenData } from '@/three/games/lobby/monitorIds'

/**
 * The links over the two monitors at the back of the hall. The pictures are painted
 * by the scene, which reports each screen's four corners; a link is mapped onto
 * them and carries the same facts as text.
 */
const props = defineProps<{
  anchors: readonly Anchor[]
  data: ScreenData
  /** Out of use while the camera visits a station. */
  away: boolean
}>()
const emit = defineEmits<{
  open: [id: MonitorId]
  hover: [id: MonitorId | null]
}>()

const SIZE = { width: 480, height: 270 }
const LINKS: Record<MonitorId, { to: string; label: string }> = {
  markets: { to: '/markets', label: 'Prediction markets' },
  club: { to: '/leaderboard', label: 'Leaderboard' },
}

const router = useRouter()

const screens = computed(() => {
  const byId = new Map(props.anchors.map((anchor) => [anchor.id, anchor]))
  return MONITOR_IDS.flatMap((id) => {
    const corners = [0, 1, 2, 3].map((k) => byId.get(`monitor:${id}:${k}`))
    if (corners.some((corner) => !corner)) return []
    const transform = quadTransform(SIZE.width, SIZE.height, corners as unknown as Quad)
    return transform ? [{ id, transform, href: router.resolve(LINKS[id].to).href }] : []
  })
})

const summary = computed<Record<MonitorId, string>>(() => ({
  markets: props.data.markets.map((m) => `${m.question} ${m.label}: ${m.percent}%.`).join(' ') || 'No open markets.',
  club: props.data.board.map((row) => `${row.rank}. ${row.you ? 'You' : row.name}, ${row.worth.toLocaleString('en-US')}.`).join(' '),
}))

function onClick(event: MouseEvent, id: MonitorId) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  emit('open', id)
}
</script>

<template>
  <div class="monitors" :class="{ 'is-away': away }">
    <a
      v-for="screen in screens"
      :key="screen.id"
      :href="screen.href"
      class="monitor"
      :style="{ transform: screen.transform }"
      :aria-label="LINKS[screen.id].label"
      :aria-describedby="`monitor-${screen.id}`"
      @click="onClick($event, screen.id)"
      @pointerenter="emit('hover', screen.id)"
      @pointerleave="emit('hover', null)"
      @focus="emit('hover', screen.id)"
      @blur="emit('hover', null)"
    >
      <span :id="`monitor-${screen.id}`" class="sr-only">{{ summary[screen.id] }}</span>
    </a>
  </div>
</template>

<style scoped>
.monitors {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.monitors.is-away {
  visibility: hidden;
}
.monitor {
  position: absolute;
  left: 0;
  top: 0;
  width: 480px;
  height: 270px;
  transform-origin: 0 0;
  pointer-events: auto;
  cursor: pointer;
}
.monitor:focus-visible {
  outline: 5px solid var(--c-neon-ink);
  outline-offset: 8px;
}
</style>
