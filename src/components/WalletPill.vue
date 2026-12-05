<script setup lang="ts">
import { onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDown, Gift } from '@lucide/vue'
import AccountRow from '@/components/AccountRow.vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import { FAUCETS } from '@/shared/economy'
import { useSessionStore } from '@/stores/session'

/** Balance button with the wallet popover. `plate` styles it for use over the 3D stage. */
withDefaults(defineProps<{ plate?: boolean }>(), { plate: false })

const session = useSessionStore()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const panelId = useId()
const format = (value: number) => Math.round(value).toLocaleString('en-US')
const time = (at: number) => new Date(at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}
function onPointer(event: PointerEvent) {
  if (root.value && !root.value.contains(event.target as Node)) open.value = false
}
watch(open, (value) => {
  if (value) {
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer, true)
  } else {
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerdown', onPointer, true)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', onPointer, true)
})
</script>

<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="wallet-btn"
      :class="plate ? 'hud-plate' : 'wallet-btn--bar'"
      :aria-expanded="open"
      :aria-controls="panelId"
      :aria-label="`Balance ${format(session.visibleBalance)} chips. Open wallet`"
      @click="open = !open"
    >
      <CasinoChip :value="1000" :size="22" blank class="-my-1 shrink-0" />
      <span class="tabular text-[0.9375rem] font-semibold">{{ format(session.visibleBalance) }}</span>
      <span v-if="!session.dailyClaimed || session.bailoutAvailable" class="size-2 rounded-full bg-gold" aria-hidden="true" />
      <ChevronDown :size="15" class="text-muted transition-transform" :class="{ 'rotate-180': open }" />
    </button>

    <Transition name="pop">
      <div
        v-if="open"
        :id="panelId"
        class="wallet-panel absolute right-0 top-[calc(100%+8px)] z-50 max-h-[calc(100dvh-5rem)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto p-5"
        role="region"
        aria-label="Wallet"
      >
        <p class="label">Balance</p>
        <p class="mt-1 font-display text-[2.6rem] leading-none font-semibold">{{ format(session.visibleBalance) }}</p>

        <div class="mt-4 grid grid-cols-2 border-y border-line py-3">
          <div>
            <p class="label">In markets</p>
            <p class="mt-0.5 font-semibold tabular">{{ format(session.marketValue) }}</p>
          </div>
          <div class="border-l border-line pl-4">
            <p class="label">Net worth</p>
            <p class="mt-0.5 font-semibold tabular text-accent">{{ format(session.netWorth) }}</p>
          </div>
        </div>

        <button
          type="button"
          class="btn mt-4 w-full"
          :class="session.dailyClaimed ? 'btn-ghost' : 'btn-primary'"
          :disabled="session.dailyClaimed"
          @click="session.claimDaily()"
        >
          <Gift :size="17" />
          {{ session.dailyClaimed ? `Daily drop collected · ${session.loginStreak}-day streak` : 'Collect daily drop' }}
        </button>

        <button v-if="session.bailoutAvailable" type="button" class="btn btn-gold mt-2 w-full" @click="session.claimBailout()">
          Out of chips: take a {{ FAUCETS.bailout }} chip bailout
        </button>

        <p class="label-neon mt-5">Recent moves</p>
        <ul class="ledger mt-2 text-sm">
          <li v-for="entry in session.history.slice(0, 5)" :key="entry.id" class="flex items-center gap-3 py-2">
            <span class="min-w-0 flex-1 truncate text-muted">{{ entry.label }}</span>
            <span class="font-semibold tabular" :class="entry.amount >= 0 ? 'text-win' : 'text-lose'">
              {{ entry.amount >= 0 ? '+' : '−' }}{{ format(Math.abs(entry.amount)) }}
            </span>
          </li>
          <li v-if="!session.history.length" class="py-2 text-muted">No moves yet.</li>
        </ul>
        <p class="mt-2 text-xs text-muted">Last move {{ session.history[0] ? time(session.history[0].at) : '—' }}</p>
        <AccountRow />
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.wallet-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  height: 44px;
  padding: 0 0.625rem 0 0.75rem;
  border-radius: 6px;
  color: var(--c-ink);
  cursor: pointer;
  transition: border-color 0.15s ease;
}
.wallet-btn--bar {
  border: 1px solid var(--c-line-strong);
  background: linear-gradient(180deg, var(--c-surface-2), var(--c-surface));
}
.wallet-btn:hover {
  border-color: var(--c-accent);
}
.wallet-panel {
  background: linear-gradient(180deg, rgb(255 255 255 / 0.03), transparent 120px), var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-top: 2px solid var(--c-accent);
  border-radius: 6px;
  box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.85);
}
.pop-enter-active,
.pop-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.22s var(--ease-out-quint);
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
