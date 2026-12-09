<script setup lang="ts">
import { computed } from 'vue'
import { Check } from '@lucide/vue'
import SunMark from '@/components/SunMark.vue'
import CasinoChip from '@/components/stage/hud/CasinoChip.vue'
import { FAUCETS } from '@/shared/economy'
import { useSessionStore } from '@/stores/session'

/**
 * The member's plaque: balance first, then net worth, the login streak and tonight's
 * drop. Balance is `visibleBalance`, so a result still being presented elsewhere is
 * not spoiled here.
 */
const session = useSessionStore()
const format = (value: number) => Math.round(value).toLocaleString('en-US')

const balance = computed(() => session.visibleBalance)
const netWorth = computed(() => session.visibleBalance + session.marketValue)
const week = computed(() => {
  const filled = session.loginStreak % 7 || (session.loginStreak ? 7 : 0)
  return Array.from({ length: 7 }, (_, i) => i < filled)
})
</script>

<template>
  <section class="plaque" aria-label="Your account">
    <SunMark class="plaque__crest" />

    <p class="label">Balance</p>
    <p class="plaque__balance tabular">
      <CasinoChip :value="1000" :size="30" class="shrink-0" />
      <span>{{ format(balance) }}</span>
    </p>

    <dl class="plaque__row">
      <div>
        <dt class="label">Net worth</dt>
        <dd class="plaque__num tabular">{{ format(netWorth) }}</dd>
      </div>
      <div>
        <dt class="label">Streak</dt>
        <dd class="plaque__streak">
          <span class="plaque__num tabular">{{ session.loginStreak }}</span>
          <span class="text-sm text-muted">{{ session.loginStreak === 1 ? 'day' : 'days' }}</span>
          <span class="plaque__pips" aria-hidden="true">
            <span v-for="(on, i) in week" :key="i" class="pip" :class="{ 'pip--on': on }" />
          </span>
        </dd>
      </div>
    </dl>

    <div class="plaque__drop" aria-live="polite">
      <button v-if="session.bailoutAvailable" type="button" class="btn btn-gold mb-2 w-full" @click="session.claimBailout()">
        Out of chips? Take a bailout
        <span class="tabular opacity-80">+{{ FAUCETS.bailout }}</span>
      </button>
      <button v-if="!session.dailyClaimed" type="button" class="btn btn-gold w-full" @click="session.claimDaily()">
        Collect your daily drop
        <span class="tabular opacity-80">+{{ format(session.dailyAmount) }}</span>
      </button>
      <p v-else class="flex items-center gap-2 text-sm text-muted">
        <Check :size="16" class="text-accent" aria-hidden="true" />
        Daily drop collected. The next one opens tomorrow.
      </p>
    </div>
  </section>
</template>

<style scoped>
.plaque {
  position: relative;
  padding: 1.5rem 1.5rem 1.25rem;
  border-radius: 14px;
  background:
    var(--g-neon) top / 100% 1px no-repeat,
    linear-gradient(180deg, color-mix(in oklab, var(--c-accent) 12%, transparent), transparent 45%),
    var(--c-surface);
  border: 1px solid var(--c-line);
  box-shadow:
    0 24px 50px -30px rgb(0 0 0 / 0.9),
    0 0 34px -20px var(--c-accent);
}
.plaque__crest {
  position: absolute;
  top: -26px;
  left: 50%;
  width: 58px;
  translate: -50% 0;
  filter: drop-shadow(0 0 8px color-mix(in oklab, var(--c-accent) 70%, transparent));
}
.plaque__balance {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 0.25rem;
  font-family: var(--font-display);
  font-size: clamp(2.5rem, 5vw, 3.25rem);
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--c-ink);
}
.plaque__row {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
  gap: 1rem;
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid var(--c-line);
}
.plaque__row > div + div {
  padding-left: 1rem;
  border-left: 1px solid var(--c-line);
}
.plaque__num {
  font-size: 1.375rem;
  font-weight: 500;
  line-height: 1.3;
}
.plaque__streak {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.375rem;
}
.plaque__pips {
  display: flex;
  gap: 4px;
  margin-left: auto;
  align-self: center;
}
.pip {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  border: 1px solid var(--c-line-strong);
}
.pip--on {
  border-color: var(--c-accent);
  background: var(--c-accent);
}
.plaque__drop {
  margin-top: 1.125rem;
  padding-top: 1rem;
  border-top: 1px solid var(--c-line);
}
</style>
