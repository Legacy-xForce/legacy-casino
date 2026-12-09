<script setup lang="ts">
/**
 * HTML pinned to 3D anchors. GameStage renders this over the canvas; each
 * anchor reported by the scene (context.setAnchors) gets a zero-size box at
 * its projected position. Content is centred on the point; it ignores the
 * pointer unless it opts in with `pointer-events-auto`.
 */
import type { Anchor } from '@/three/core/types'

defineProps<{ anchors: readonly Anchor[] }>()
defineSlots<{ anchor(props: { anchor: Anchor }): unknown }>()
</script>

<template>
  <div class="stage-overlay pointer-events-none absolute inset-0 z-1 overflow-hidden">
    <div
      v-for="anchor in anchors"
      :key="anchor.id"
      class="stage-anchor absolute left-0 top-0 size-0"
      :class="{ 'stage-anchor--hidden': !anchor.visible }"
      :style="{ transform: `translate3d(${anchor.x}px, ${anchor.y}px, 0)` }"
      :data-anchor="anchor.id"
    >
      <div class="stage-anchor__content">
        <slot name="anchor" :anchor="anchor" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.stage-anchor {
  will-change: transform;
  transition: opacity 160ms ease;
}
.stage-anchor--hidden {
  opacity: 0;
  visibility: hidden;
}
.stage-anchor__content {
  position: absolute;
  left: 0;
  top: 0;
  transform: translate(-50%, -50%);
  white-space: nowrap;
}
</style>
