<script setup lang="ts">
import { computed } from 'vue'
import { Clock, RotateCcw, Spade, Users } from '@lucide/vue'
import ChipTray from '@/components/ChipTray.vue'
import TableChat from '@/components/TableChat.vue'
import Blackjack2D from '@/components/fallback/Blackjack2D.vue'
import { BLACKJACK_RULES } from '@/shared/blackjack/rules'
import { useBlackjackStore } from '@/stores/blackjack'
import { useSessionStore } from '@/stores/session'

const table = useBlackjackStore()
const session = useSessionStore()
const can = (move: 'hit' | 'stand' | 'double' | 'split') => table.legal.includes(move)
const waiting = computed(() => table.snapshot.phase === 'WAITING_FOR_BETS' && !table.animating)
const canDeal = computed(() => !!table.yourSeat && waiting.value && table.bet >= BLACKJACK_RULES.minBet && table.bet <= session.balance)
const showTimer = computed(() => table.canAct || !!table.insuranceOffer)
</script>

<template>
  <div class="space-y-4">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p class="text-[10px] font-bold tracking-[0.2em] text-muted">6-DECK SHOE · S17 · 3:2 NATURALS</p>
        <h1 class="mt-1 font-display text-2xl font-extrabold sm:text-3xl">Blackjack <span class="text-base font-semibold text-muted">· Table 2</span></h1>
      </div>
      <div class="flex items-center gap-2">
        <span class="pill flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"><Users :size="13" /> {{ table.occupied }}/5 seats</span>
        <span class="pill flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-win"><Spade :size="13" /> Hand #{{ table.handNo }}</span>
        <span v-if="showTimer" class="pill flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-gold" aria-live="polite"><Clock :size="13" /> {{ table.countdown }}s</span>
      </div>
    </header>

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div class="space-y-4">
        <Blackjack2D />

        <section v-if="table.insuranceOffer" class="card flex flex-wrap items-center gap-2 p-3" aria-live="assertive">
          <p class="flex-1 text-xs font-bold">
            <template v-if="table.insuranceOffer.evenMoney">Dealer shows an ace. Take even money (1:1 now)?</template>
            <template v-else>Dealer shows an ace. Insure for {{ table.insuranceOffer.amount }} chips (pays 2:1)?</template>
          </p>
          <button class="btn btn-gold text-xs" @click="table.insure(true)">{{ table.insuranceOffer.evenMoney ? 'Even money' : 'Insure' }}</button>
          <button class="btn btn-ghost text-xs" @click="table.insure(false)">No thanks</button>
        </section>

        <section class="card p-3">
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-primary flex-1 text-xs" :disabled="!can('hit')" @click="table.hit()">Hit</button>
            <button class="btn btn-ghost flex-1 text-xs" :disabled="!can('stand')" @click="table.stand()">Stand</button>
            <button class="btn btn-ghost flex-1 text-xs" :disabled="!can('double')" @click="table.double()">Double</button>
            <button class="btn btn-ghost flex-1 text-xs" :disabled="!can('split')" @click="table.split()">Split</button>
          </div>
          <p class="mt-2 text-center text-[11px] text-muted" aria-live="polite">
            <template v-if="table.canAct">Your turn · {{ table.countdown }}s, then auto-stand</template>
            <template v-else-if="table.snapshot.turn && !table.insuranceOffer">Waiting for {{ table.snapshot.seats.find((s) => s.seat === table.snapshot.turn!.seat)?.name }}…</template>
          </p>
        </section>

        <ChipTray v-model="table.bet" :max="BLACKJACK_RULES.maxBet" />

        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-gold text-xs" :disabled="!!table.yourSeat || !waiting" @click="table.sit(table.seats.find((s) => !s.userId)?.seat ?? 0)">Take a seat</button>
          <button class="btn btn-primary text-xs" :disabled="!canDeal" @click="table.start()">
            <Spade :size="15" /> Deal hand · {{ table.bet.toLocaleString() }} chips
          </button>
          <button class="btn btn-ghost text-xs" :disabled="!table.yourSeat || !waiting" @click="table.leave()"><RotateCcw :size="14" /> Leave table</button>
        </div>
      </div>

      <aside class="space-y-4">
        <section class="card p-4">
          <h2 class="font-display text-sm font-extrabold">Hand journal</h2>
          <div class="mt-3 space-y-2">
            <p v-for="(entry, index) in table.log.slice(0, 8)" :key="index" class="rounded-lg bg-surface2 px-3 py-2 text-[11px]" :class="index === 0 ? 'text-win' : 'text-muted'">{{ entry }}</p>
          </div>
        </section>
        <TableChat room-id="table-2" title="Table 2 chat" class="xl:hidden" />
        <section class="card p-4 text-[11px] leading-relaxed text-muted">
          <h2 class="mb-2 font-display text-sm font-extrabold text-ink">Rules</h2>
          6 decks, reshuffled at 75% penetration. Dealer stands on all 17s and peeks for blackjack. Blackjack pays 3:2; 21 after a split pays 1:1. Double on any two cards, also after a split. Split up to 4 hands; split aces get one card each and may be resplit once. Insurance pays 2:1, even money offered. Timeouts auto-stand.
        </section>
      </aside>
    </div>
  </div>
</template>
