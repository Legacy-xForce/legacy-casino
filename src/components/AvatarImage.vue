<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * A profile picture. Animated ones play, as the browser decodes them; with reduced
 * motion the first frame is drawn once and held.
 */
const props = defineProps<{ src: string }>()
const emit = defineEmits<{ error: [] }>()

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const still = ref(query?.matches ?? false)
const onChange = () => (still.value = query!.matches)
onMounted(() => query?.addEventListener('change', onChange))
onBeforeUnmount(() => query?.removeEventListener('change', onChange))

const canvas = ref<HTMLCanvasElement | null>(null)
function hold(event: Event) {
  const image = event.target as HTMLImageElement
  const target = canvas.value
  if (!target) return
  target.width = image.naturalWidth
  target.height = image.naturalHeight
  // Drawing an animated image to a canvas takes its first frame.
  target.getContext('2d')?.drawImage(image, 0, 0)
}
</script>

<template>
  <span class="block size-full overflow-hidden rounded-full">
    <template v-if="still">
      <canvas ref="canvas" class="size-full object-cover" />
      <img :key="props.src" :src="props.src" alt="" class="hidden" @load="hold" @error="emit('error')" />
    </template>
    <img v-else :src="props.src" alt="" class="size-full object-cover" @error="emit('error')" />
  </span>
</template>
