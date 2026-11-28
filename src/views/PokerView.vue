<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Clock, Hand, Plus, Trophy } from '@lucide/vue'
import TableChat from '@/components/TableChat.vue'
import Poker2D from '@/components/fallback/Poker2D.vue'
import { POKER_RULES, usePokerStore } from '@/stores/poker'

const game = usePokerStore()
const snap = computed(() => game.snapshot)
const legal = computed(() => game.legal)
const freeSeats = computed(() => snap.value.seats.filter((seat) => !seat.playerId).length)
const raiseTo = ref(0)

// Reset the raise slider to the minimum whenever a new decision arrives.
watch(
  () => legal.value && `${legal.value.seat}-${legal.value.minRaiseTo}-${snap.value.handId}`,
  () => {
    if (legal.value) raiseTo.value = legal.value.minRaiseTo
  },
  { immediate: true },
)

const presets = computed(() => {
  const l = legal.value
  if (!l || !l.canRaise) return []
  const pot = snap.value.potTotal + l.call
  const sizes = [
    { label: 'Min', to: l.minRaiseTo },
    { label: '½ pot', to: l.committed + l.call + Math.round(pot / 2) },
    { label: 'Pot', to: l.committed + l.call + pot },
  ]
  return sizes.map((s) => ({ ...s, to: Math.max(l.minRaiseTo, Math.min(l.maxRaiseTo, s.to)) }))
})

function joinActive() {
  if (game.activeTable) game.join(game.activeTable.id)
}

onMounted(() => game.resume())
</script>

<template>
  <div class="space-y-4">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="text-[10px] font-bold tracking-[0.2em] text-muted">NO-LIMIT TEXAS HOLD'EM · 5/10 · ZERO RAKE</p>
        <h1 class="mt-1 font-display text-2xl font-extrabold sm:text-3xl">Poker</h1>
        <p class="mt-1 text-sm text-muted">10 seats per hand. Unlimited tables — a new one opens when the lobby fills.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="item in game.tables"
          :key="item.id"
          class="btn focus-ring !py-2 text-xs"
          :class="game.activeTableId === item.id ? 'btn-primary' : 'btn-ghost'"
          @click="game.selectTable(item.id)"
        >
          {{ item.name }} <span class="opacity-60">{{ item.seats.filter((seat) => seat.userId).length }}/10</span>
        </button>
        <button class="btn btn-ghost !py-2 text-xs" @click="game.createTable()"><Plus :size="14" /> New table</button>
      </div>
    </header>

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div class="space-y-4">
        <Poker2D @sit="joinActive()" />

        <section class="card p-3" aria-label="Your actions">
          <div class="mb-2 flex items-center justify-between text-[11px]">
            <span v-if="game.yourTurn" class="flex items-center gap-1 font-extrabold text-gold" aria-live="polite"><Clock :size="13" /> Your turn · {{ game.countdown }}s</span>
            <span v-else-if="snap.toAct" class="text-muted">Waiting for {{ snap.seats.find((s) => s.seat === snap.toAct!.seat)?.name }} · {{ game.countdown }}s</span>
            <span v-else class="text-muted">{{ snap.phase === 'WAITING' ? 'Waiting for players' : '…' }}</span>
            <span v-if="legal" class="tabular text-muted">Stack {{ legal.stack.toLocaleString() }} · in front {{ legal.committed }}</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-ghost flex-1 !px-2 text-[11px] font-extrabold text-lose" :disabled="!legal" @click="game.act('fold')">Fold</button>
            <button v-if="!legal || legal.check" class="btn btn-primary flex-1 !px-2 text-[11px] font-extrabold" :disabled="!legal?.check" @click="game.act('check')">Check</button>
            <button v-else class="btn btn-primary flex-1 !px-2 text-[11px] font-extrabold" @click="game.act(legal.call >= legal.stack ? 'all-in' : 'call')">
              Call {{ legal.call.toLocaleString() }}
            </button>
            <button
              class="btn btn-primary flex-1 !px-2 text-[11px] font-extrabold"
              :disabled="!legal?.canRaise"
              @click="game.act(legal!.raiseKind, raiseTo)"
            >
              {{ legal?.raiseKind === 'bet' ? 'Bet' : 'Raise to' }} {{ legal?.canRaise ? raiseTo.toLocaleString() : '' }}
            </button>
            <button class="btn btn-gold flex-1 !px-2 text-[11px] font-extrabold" :disabled="!legal?.allIn" @click="game.act('all-in')">
              All in {{ legal ? (legal.stack + legal.committed).toLocaleString() : '' }}
            </button>
          </div>
          <div v-if="legal?.canRaise" class="mt-3 flex flex-wrap items-center gap-2">
            <button v-for="preset in presets" :key="preset.label" class="btn btn-ghost !px-2 !py-1 text-[10px]" @click="raiseTo = preset.to">{{ preset.label }}</button>
            <label class="flex flex-1 items-center gap-2 text-[10px] text-muted">
              <span class="sr-only">Raise to</span>
              <input v-model.number="raiseTo" type="range" class="flex-1" :min="legal.minRaiseTo" :max="legal.maxRaiseTo" :step="POKER_RULES.smallBlind" />
              <input v-model.number="raiseTo" type="number" class="w-20 rounded-md border border-line bg-surface2 px-2 py-1 text-xs tabular text-ink" :min="legal.minRaiseTo" :max="legal.maxRaiseTo" />
            </label>
          </div>
        </section>
      </div>

      <aside class="space-y-4">
        <section class="card p-4">
          <h2 class="font-display text-sm font-extrabold">{{ snap.tableName }}</h2>
          <div class="mt-3 space-y-2 text-xs">
            <div class="flex justify-between"><span class="text-muted">Blinds</span><span class="font-bold">{{ snap.smallBlind }} / {{ snap.bigBlind }}</span></div>
            <div class="flex justify-between"><span class="text-muted">Players</span><span class="font-bold">{{ 10 - freeSeats }}/10</span></div>
            <div class="flex justify-between"><span class="text-muted">Free seats</span><span class="font-bold text-win">{{ freeSeats }}</span></div>
            <div class="flex justify-between"><span class="text-muted">Your tables</span><span class="font-bold">{{ game.seatedTables }}</span></div>
          </div>
          <button class="btn btn-primary mt-4 w-full !py-2 text-xs" :disabled="!!game.yourSeat || freeSeats === 0" @click="joinActive()">
            <Hand :size="14" /> Join table · {{ POKER_RULES.buyIn.toLocaleString() }} chips
          </button>
          <button class="btn btn-ghost mt-2 w-full !py-2 text-xs" :disabled="!game.yourSeat || !!game.yourSeat?.leaving" @click="game.leave()">Leave table</button>
        </section>
        <section class="card p-4">
          <h2 class="flex items-center gap-2 font-display text-sm font-extrabold"><Trophy :size="15" class="text-gold" /> Cash game</h2>
          <ul class="mt-3 space-y-2 text-[11px] leading-relaxed text-muted">
            <li><span class="font-bold text-ink">Buy-in:</span> 1,000 chips = 100 big blinds.</li>
            <li><span class="font-bold text-ink">Rake:</span> none — chips stay in the group.</li>
            <li><span class="font-bold text-ink">Action timer:</span> 10 seconds (15 heads-up), then auto check or fold.</li>
            <li><span class="font-bold text-ink">Side pots:</span> exact; odd chips go to the first winner left of the button.</li>
            <li><span class="font-bold text-ink">Showdown:</span> other hole cards stay hidden until shown; folded hands are mucked.</li>
          </ul>
        </section>
        <TableChat room-id="poker" title="Poker chat" class="xl:hidden" />
      </aside>
    </div>
  </div>
</template>
