<script setup lang="ts">
import { Volume2, VolumeX } from '@lucide/vue'
import { setMuted, shell, tap } from './shell'

/** Visible mute switch. State persists in localStorage and drives `sfx.setMuted`. */
withDefaults(defineProps<{ plate?: boolean }>(), { plate: true })

function toggle() {
  setMuted(!shell.muted)
  if (!shell.muted) tap('ui-tap')
}
</script>

<template>
  <button
    type="button"
    class="hud-icon-btn"
    :class="{ 'hud-plate': plate }"
    :aria-pressed="!shell.muted"
    aria-label="Sound"
    :title="shell.muted ? 'Sound off' : 'Sound on'"
    @click="toggle"
  >
    <VolumeX v-if="shell.muted" :size="19" />
    <Volume2 v-else :size="19" />
  </button>
</template>
