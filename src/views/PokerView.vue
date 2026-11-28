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
/** The controls exist only while it is your turn, floating above the page. */
const docked = computed(() => !!game.yourTurn)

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
  <div class="poker-page">
    <header class="poker-head">
      <div>
        <p class="poker-head__eyebrow">No-limit Texas Hold'em <span aria-hidden="true">·</span> 5/10 <span aria-hidden="true">·</span> Zero rake</p>
        <h1 class="poker-head__title">Poker</h1>
        <p class="poker-head__sub">10 seats per hand. Unlimited tables — a new one opens when the lobby fills.</p>
      </div>

      <div class="poker-tabs" role="tablist" aria-label="Tables">
        <button
          v-for="item in game.tables"
          :key="item.id"
          role="tab"
          type="button"
          class="poker-tab"
          :class="{ 'is-active': game.activeTableId === item.id }"
          :aria-selected="game.activeTableId === item.id"
          @click="game.selectTable(item.id)"
        >
          <span class="poker-tab__name">{{ item.name }}</span>
          <span class="poker-tab__count tabular">{{ item.seats.filter((seat) => seat.userId).length }}/10</span>
        </button>
        <button type="button" class="poker-tab poker-tab--new" @click="game.createTable()">
          <Plus :size="14" aria-hidden="true" /> New table
        </button>
      </div>
    </header>

    <div class="poker-layout">
      <div class="poker-main">
        <Poker2D @sit="joinActive()" />

        <section v-if="docked" class="poker-actions is-docked" aria-label="Your actions">
          <div class="poker-actions__head">
            <span v-if="game.yourTurn" class="poker-turn" aria-live="polite">
              <Clock :size="14" aria-hidden="true" /> Your turn <strong class="tabular">{{ game.countdown }}s</strong>
            </span>
            <span v-else-if="snap.toAct" class="poker-wait">
              Waiting for {{ snap.seats.find((s) => s.seat === snap.toAct!.seat)?.name }}
              <span class="tabular">· {{ game.countdown }}s</span>
            </span>
            <span v-else class="poker-wait">{{ snap.phase === 'WAITING' ? 'Waiting for players' : '…' }}</span>
            <span class="poker-actions__stack tabular">Stack {{ legal?.stack.toLocaleString() ?? '—' }} <span aria-hidden="true">·</span> in front {{ legal?.committed ?? 0 }}</span>
          </div>

          <div class="poker-actions__row">
            <button class="pa pa--fold" :disabled="!legal" @click="game.act('fold')">Fold</button>
            <button v-if="!legal || legal.check" class="pa pa--call" :disabled="!legal?.check" @click="game.act('check')">Check</button>
            <button v-else class="pa pa--call" @click="game.act(legal.call >= legal.stack ? 'all-in' : 'call')">
              Call <strong class="tabular">{{ legal.call.toLocaleString() }}</strong>
            </button>
            <button class="pa pa--raise" :disabled="!legal?.canRaise" @click="game.act(legal!.raiseKind, raiseTo)">
              {{ legal?.raiseKind === 'bet' ? 'Bet' : 'Raise to' }} <strong class="tabular">{{ legal?.canRaise ? raiseTo.toLocaleString() : '' }}</strong>
            </button>
            <button class="pa pa--allin" :disabled="!legal?.allIn" @click="game.act('all-in')">
              All in <strong class="tabular">{{ legal ? (legal.stack + legal.committed).toLocaleString() : '' }}</strong>
            </button>
          </div>

          <div v-if="legal?.canRaise" class="poker-sizing">
            <button v-for="preset in presets" :key="preset.label" class="poker-sizing__preset" @click="raiseTo = preset.to">{{ preset.label }}</button>
            <label class="poker-sizing__slider">
              <span class="sr-only">Raise to</span>
              <input v-model.number="raiseTo" type="range" :min="legal.minRaiseTo" :max="legal.maxRaiseTo" :step="POKER_RULES.smallBlind" />
            </label>
            <input v-model.number="raiseTo" type="number" class="poker-sizing__input tabular" aria-label="Raise amount" :min="legal.minRaiseTo" :max="legal.maxRaiseTo" />
          </div>
        </section>
      </div>

      <aside class="poker-side">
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

<style scoped>
/* Immersive routes skip the page padding from App.vue, so add our own.
   The table is a fixed, single-screen view: never scroll to reach an action. */
.poker-page { min-width: 0; height: 100%; overflow: hidden; padding-top: 1rem; padding-bottom: 1rem; }
@media (max-width: 1023px) { .poker-page { padding-top: 3.25rem; } }
.poker-head { display: grid; gap: 1rem; margin-bottom: 1.25rem; }
.poker-head__eyebrow {
  font-family: var(--font-sans);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-brass);
}
.poker-head__title { margin-top: 0.15rem; font-family: var(--font-display); font-size: clamp(2rem, 4vw, 2.75rem); font-weight: 600; line-height: 1; letter-spacing: -0.01em; }
.poker-head__sub { margin-top: 0.35rem; font-size: 0.875rem; color: var(--c-muted); }
.poker-tabs { display: flex; gap: 0.4rem; overflow-x: auto; padding-bottom: 0.2rem; }
.poker-tab {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 36px;
  padding: 0.35rem 0.75rem;
  border-radius: 999px;
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--c-muted);
  background: var(--c-surface-2);
  box-shadow: inset 0 0 0 1px var(--c-line);
}
.poker-tab:hover { color: var(--c-ink); }
.poker-tab.is-active { color: #151008; background: linear-gradient(180deg, var(--c-brass-hi), var(--c-brass)); box-shadow: none; }
.poker-tab__count { opacity: 0.7; font-size: 0.6875rem; }
.poker-tab--new { border-style: dashed; border-color: var(--c-line-strong); }

.poker-layout { display: grid; gap: 1rem; align-items: start; }
.poker-main { display: grid; gap: 0.85rem; min-width: 0; }
.poker-side { display: grid; gap: 1rem; min-width: 0; }
@media (min-width: 1280px) {
  .poker-layout { grid-template-columns: minmax(0, 1fr) 300px; }
}

.poker-actions {
  display: grid;
  gap: 0.55rem;
  padding: 0.65rem 0.75rem 0.75rem;
  border-radius: 10px;
  background: linear-gradient(180deg, var(--c-surface-2), var(--c-surface));
  box-shadow: inset 0 0 0 1px var(--c-line);
}
/* Your turn: the controls rise to a fixed dock so they never need scrolling. */
.poker-actions.is-docked {
  position: fixed;
  z-index: 45;
  left: 50%;
  bottom: max(0.75rem, env(safe-area-inset-bottom));
  width: min(1040px, calc(100% - 2rem));
  transform: translateX(-50%);
  background: color-mix(in oklab, var(--c-surface) 93%, transparent);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--c-brass) 60%, transparent),
    0 26px 60px -18px rgb(0 0 0 / 0.95),
    0 0 30px -14px var(--c-gold);
  animation: dock-rise 240ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
@keyframes dock-rise {
  from { transform: translate(-50%, 30px); opacity: 0; }
  to { transform: translate(-50%, 0); opacity: 1; }
}
.poker-actions__head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 1.3rem; }
.poker-turn { display: inline-flex; align-items: center; gap: 0.4rem; font-family: var(--font-sans); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--c-gold); }
.poker-turn strong { font-size: 0.875rem; }
.poker-wait { font-family: var(--font-sans); font-size: 0.75rem; color: var(--c-muted); }
.poker-actions__stack { font-size: 0.6875rem; color: var(--c-muted); white-space: nowrap; }

.poker-actions__row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.4rem; }
.pa {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 0.3rem;
  min-height: 42px;
  padding: 0.35rem 0.5rem;
  border-radius: 7px;
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  transition: transform 120ms, box-shadow 120ms, background-color 120ms;
}
.pa strong { font-size: 0.8125rem; }
.pa:active:not(:disabled) { transform: translateY(1px); }
.pa:focus-visible { outline: 2px solid var(--c-focus); outline-offset: 2px; }
.pa:disabled { opacity: 0.38; cursor: default; }
.pa--fold { color: var(--c-lose); background: color-mix(in oklab, var(--c-lose) 14%, var(--c-surface-3)); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c-lose) 45%, transparent); }
.pa--fold:hover:not(:disabled) { background: color-mix(in oklab, var(--c-lose) 24%, var(--c-surface-3)); }
.pa--call { color: var(--c-ink); background: linear-gradient(180deg, var(--c-surface-3), var(--c-surface-2)); box-shadow: inset 0 0 0 1px var(--c-line-strong); }
.pa--call:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--c-brass); }
.pa--raise { color: #1a1206; background: linear-gradient(180deg, var(--c-brass-hi), var(--c-brass)); }
.pa--raise:hover:not(:disabled) { box-shadow: 0 0 18px -6px var(--c-brass); }
.pa--allin { color: var(--c-gold); background: color-mix(in oklab, var(--c-gold) 12%, var(--c-surface-3)); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--c-gold) 50%, transparent); }
.pa--allin:hover:not(:disabled) { background: color-mix(in oklab, var(--c-gold) 22%, var(--c-surface-3)); }

.poker-sizing { display: flex; align-items: center; gap: 0.4rem; }
.poker-sizing__preset {
  flex: none;
  padding: 0.2rem 0.6rem;
  border-radius: 999px;
  font-family: var(--font-sans);
  font-size: 0.625rem;
  font-weight: 700;
  color: var(--c-muted);
  background: var(--c-surface-3);
}
.poker-sizing__preset:hover { color: var(--c-ink); }
.poker-sizing__slider { display: flex; flex: 1; min-width: 0; }
.poker-sizing__slider input { width: 100%; accent-color: var(--c-brass); }
.poker-sizing__input {
  flex: none;
  width: 4.5rem;
  padding: 0.2rem 0.35rem;
  border-radius: 5px;
  font-size: 0.75rem;
  color: var(--c-ink);
  background: var(--c-surface-3);
  box-shadow: inset 0 0 0 1px var(--c-line-strong);
}
@media (max-width: 560px) {
  .poker-actions__row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .poker-actions__stack { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .pa { transition: none; }
  .poker-actions.is-docked { animation: none; }
}
</style>
