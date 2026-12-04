<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import ChipTray from '@/components/ChipTray.vue'
import RoomArt from '@/components/art/RoomArt.vue'
import ActionButton from './ActionButton.vue'
import GameShell from './GameShell.vue'
import ResultBanner from './ResultBanner.vue'
import type { ResultTier } from './types'

/** Dev-only reference page for the HUD primitives: /hud?banner=small|big|huge|lose|push */
const route = useRoute()
const bet = ref(100)
const banner = ref<ResultTier | null>((route.query.banner as ResultTier) || null)
const amounts: Record<ResultTier, number> = { lose: 0, push: 0, small: 200, big: 2400, huge: 48000 }
const tiers: ResultTier[] = ['lose', 'push', 'small', 'big', 'huge']
const insets = ref({ top: 0, bottom: 0 })
</script>

<template>
  <GameShell title="Blackjack" @insets="insets = $event">
    <template #stage>
      <div class="relative h-full w-full bg-black">
        <RoomArt room="blackjack" class="opacity-90" />
      </div>
    </template>

    <template #info> <span class="text-muted">Table 2 ·</span> Hand <span class="tabular">#41</span> </template>

    <template #status> <span class="text-accent">Your turn</span> <span class="tabular text-muted">· 0:12</span> </template>

    <template #banner>
      <ResultBanner
        v-if="banner"
        :key="banner"
        :tier="banner"
        :amount="amounts[banner]"
        :detail="banner === 'huge' ? 'Five-card 21 on the split' : banner === 'big' ? 'Blackjack pays 3 to 2' : undefined"
        @dismiss="banner = null"
      />
    </template>

    <template #actions>
      <ChipTray v-model="bet" :max="5000" />
      <div class="hud-actions">
        <ActionButton variant="primary" hotkey="h">Hit</ActionButton>
        <ActionButton hotkey="s">Stand</ActionButton>
        <ActionButton hotkey="d" :sub="`${bet.toLocaleString()} chips`">Double</ActionButton>
        <ActionButton hotkey="p" disabled>Split</ActionButton>
      </div>
    </template>

    <template #drawer>
      <h3>The table</h3>
      <p>Six decks, reshuffled at 75% penetration. Dealer stands on all 17s. Double after split allowed.</p>
      <h3>Payouts</h3>
      <table>
        <tbody>
          <tr>
            <th>Blackjack</th>
            <td>3 to 2</td>
          </tr>
          <tr>
            <th>Win</th>
            <td>1 to 1</td>
          </tr>
          <tr>
            <th>Insurance</th>
            <td>2 to 1</td>
          </tr>
        </tbody>
      </table>
      <h3>Demo: result banners</h3>
      <div class="mt-2 flex flex-wrap gap-2">
        <button v-for="tier in tiers" :key="tier" type="button" class="btn btn-ghost" @click="banner = tier">{{ tier }}</button>
      </div>
      <p class="mt-3 text-sm">Insets: top {{ insets.top }}px, bottom {{ insets.bottom }}px</p>
    </template>
  </GameShell>
</template>
