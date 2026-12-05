<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AvatarImage from '@/components/AvatarImage.vue'
import { quadTransform, type Quad } from '@/lib/quad'
import type { Anchor } from '@/three/core/types'
import { avatarBox, BOARD, MONITOR_IDS, type MonitorId, type ScreenData } from '@/three/games/lobby/monitorIds'

/**
 * The links over the two monitors at the back of the hall. The pictures are painted
 * by the scene, which reports each screen's four corners; a link is mapped onto
 * them and carries the same facts as text.
 */
const props = defineProps<{
  anchors: readonly Anchor[]
  data: ScreenData
  /** Links out of use: the camera is visiting a station, or the screen is narrow. Pictures stay. */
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

/** Accounts without a picture answer 404: their painted initials stay. */
const broken = ref(new Set<string>())
const pictures = computed(() => {
  const scale = SIZE.width / BOARD.grid.width
  return props.data.board.flatMap((row, index) => {
    if (!row.avatarUrl || broken.value.has(row.avatarUrl)) return []
    const box = avatarBox(index)
    const size = `${box.size * scale}px`
    return [{ src: row.avatarUrl, style: { left: `${box.x * scale}px`, top: `${box.y * scale}px`, width: size, height: size } }]
  })
})

const screens = computed(() => {
  const byId = new Map(props.anchors.map((anchor) => [anchor.id, anchor]))
  return MONITOR_IDS.flatMap((id) => {
    const corners = [0, 1, 2, 3].map((k) => byId.get(`monitor:${id}:${k}`))
    if (corners.some((corner) => !corner)) return []
    const transform = quadTransform(SIZE.width, SIZE.height, corners as unknown as Quad)
    // False once the screen is out of shot, including behind the camera, where its corners mirror.
    const inShot = corners.some((corner) => corner!.visible)
    return transform ? [{ id, transform, inShot, href: router.resolve(LINKS[id].to).href }] : []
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
      <template v-if="screen.id === 'club' && screen.inShot">
        <span v-for="picture in pictures" :key="picture.src" class="monitor__picture" :style="picture.style" aria-hidden="true">
          <AvatarImage :src="picture.src" @error="broken = new Set(broken).add(picture.src)" />
        </span>
      </template>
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
.monitors.is-away .monitor {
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
/* Matched to the screen's brightness, so a picture does not float off the glass. */
.monitor__picture {
  position: absolute;
  visibility: visible;
  filter: brightness(0.9) saturate(0.95);
  pointer-events: none;
}
.monitor:focus-visible {
  outline: 5px solid var(--c-neon-ink);
  outline-offset: 8px;
}
</style>
