<script setup lang="ts">
/** Dev only, temporary: hear each skeleton shout on its own. */
import { sfx, type SfxName } from '@/audio'
import { setMuted, shell } from '@/components/stage/hud/shell'

const voices: { name: SfxName; says: string; when: string }[] = [
  { name: 'voice-hey', says: '¡Eh!', when: 'First win of a spin' },
  { name: 'voice-ole', says: '¡Olé!', when: 'Second win in a chain' },
  { name: 'voice-orale', says: '¡Órale!', when: 'Third win in a chain' },
  { name: 'voice-ajua', says: '¡Ajúa!', when: 'Fourth win onwards, and big wins' },
  { name: 'voice-ay', says: '¡Ay! (the lady)', when: 'A wild appears' },
  { name: 'voice-ayayay', says: '¡Ay, ay, ay!', when: 'Free spins awarded' },
  { name: 'voice-laugh', says: 'Laughter', when: 'Huge win' },
]

function play(name: SfxName) {
  if (shell.muted) setMuted(false)
  sfx.unlock()
  sfx.play(name)
}
</script>

<template>
  <div class="page">
    <h1 class="mb-4 text-2xl font-medium">Voice test</h1>
    <ul class="flex max-w-md flex-col gap-2">
      <li v-for="voice in voices" :key="voice.name">
        <button type="button" class="hud-plate w-full cursor-pointer px-4 py-3 text-left" @click="play(voice.name)">
          <strong class="block text-lg">{{ voice.says }}</strong>
          <span class="text-sm text-muted">{{ voice.when }} · {{ voice.name }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
