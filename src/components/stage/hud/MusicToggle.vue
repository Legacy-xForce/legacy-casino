<script setup lang="ts">
import { Music } from '@lucide/vue'
import { setMusicMuted, shell, tap } from './shell'

/** Mutes the music only; sound effects and voices carry on. Persists like the sound switch. */
function toggle() {
  setMusicMuted(!shell.musicMuted)
  tap('ui-tap')
}
</script>

<template>
  <button
    type="button"
    class="hud-icon-btn hud-plate music-toggle"
    :class="{ 'is-off': shell.musicMuted || shell.muted }"
    :aria-pressed="!shell.musicMuted"
    :disabled="shell.muted"
    aria-label="Music"
    :title="shell.muted ? 'All sound is off' : shell.musicMuted ? 'Music off' : 'Music on'"
    @click="toggle"
  >
    <Music :size="19" />
  </button>
</template>

<style scoped>
/* A struck-through note, matching the crossed speaker beside it. */
.music-toggle {
  position: relative;
}
.music-toggle.is-off::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 26px;
  height: 2px;
  border-radius: 1px;
  background: currentColor;
  transform: translate(-50%, -50%) rotate(45deg);
}
</style>
