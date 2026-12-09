<script setup lang="ts">
/**
 * The alert for a full wild meter: every multiplier doubles. It sits in the game
 * shell's aria-live banner, so it is read out as it appears, and stays for as long
 * as the board presents the upgrade.
 */
defineProps<{
  /** Meter level reached. */
  level: number
  /** Highest multiplier of the new ladder. */
  top: number
  /** Free spins the upgrade added (0 once the round is at its limit). */
  awarded: number
}>()
</script>

<template>
  <div class="upgrade">
    <p class="upgrade__text">
      <span class="upgrade__eyebrow">Wild meter full</span>
      <strong class="upgrade__title">Multipliers ×2</strong>
      <span class="upgrade__detail tabular"
        >Up to ×{{ top.toLocaleString('en-US') }} from the next spin<template v-if="awarded">
          · +{{ awarded }} free spin{{ awarded > 1 ? 's' : '' }}</template
        ></span
      >
    </p>
  </div>
</template>

<style scoped>
.upgrade {
  animation: upgrade-in 420ms var(--ease-out-quint) both;
}
.upgrade__text {
  display: grid;
  justify-items: center;
  gap: 0.2rem;
  width: min(30rem, calc(100vw - 2rem));
  padding: 1.1rem 1.5rem 1.3rem;
  border: 2px solid var(--c-neon-amber);
  border-radius: 20px;
  background: rgb(8 2 20 / 0.9);
  box-shadow:
    0 0 36px rgb(255 176 46 / 0.5),
    inset 0 0 28px rgb(255 176 46 / 0.2),
    0 24px 60px -20px rgb(0 0 0 / 0.9);
  text-align: center;
}
.upgrade__eyebrow {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: var(--c-neon-amber);
}
.upgrade__title {
  padding-right: 0.08em;
  font-size: clamp(1.6rem, min(7vmin, 7.2vw), 3rem);
  white-space: nowrap;
  font-style: italic;
  font-weight: 700;
  line-height: 1.05;
  text-transform: uppercase;
  background: var(--g-sunset);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 14px rgb(255 42 138 / 0.65));
}
.upgrade__detail {
  font-size: 0.95rem;
  color: var(--c-neon-ink);
}
@keyframes upgrade-in {
  from {
    opacity: 0;
    transform: scale(0.7);
  }
}
@media (prefers-reduced-motion: reduce) {
  .upgrade {
    animation: none;
  }
}
</style>
