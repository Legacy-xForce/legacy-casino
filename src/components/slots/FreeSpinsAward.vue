<script setup lang="ts">
/**
 * The alert for a free spins award (and a retrigger). It sits in the game shell's
 * aria-live banner, so it is read out as it appears, and stays for as long as the
 * board presents the award.
 */
defineProps<{ awarded: number; retrigger: boolean; left: number }>()
</script>

<template>
  <div class="award">
    <span class="award__rays" aria-hidden="true" />
    <p class="award__text">
      <strong class="award__count tabular">{{ retrigger ? `+${awarded}` : awarded }}</strong>
      <span class="award__title">{{ retrigger ? 'more free spins' : 'free spins' }}</span>
      <span class="award__detail">{{ retrigger ? `${left} to play` : 'The multiplier keeps climbing between spins' }}</span>
    </p>
  </div>
</template>

<style scoped>
.award {
  position: relative;
  animation: award-in 420ms var(--ease-out-quint) both;
}
/* Out of flow, so the burst can be wider than the screen without pushing the card. */
.award__rays {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: min(130vw, 760px);
  aspect-ratio: 1;
  border-radius: 999px;
  background: repeating-conic-gradient(rgb(25 211 255 / 0.4) 0 4deg, transparent 4deg 15deg);
  -webkit-mask-image: radial-gradient(closest-side, #000 20%, transparent);
  mask-image: radial-gradient(closest-side, #000 20%, transparent);
  animation: award-rays 24s linear infinite;
}
.award__text {
  position: relative;
  display: grid;
  justify-items: center;
  width: min(26rem, calc(100vw - 2rem));
  padding: 1.25rem 2rem 1.5rem;
  border: 2px solid var(--c-neon-cyan);
  border-radius: 20px;
  background: rgb(8 2 20 / 0.9);
  box-shadow:
    0 0 36px rgb(25 211 255 / 0.55),
    inset 0 0 28px rgb(25 211 255 / 0.22),
    0 24px 60px -20px rgb(0 0 0 / 0.9);
  text-align: center;
}
.award__count {
  padding-right: 0.08em;
  font-size: clamp(5rem, 16vmin, 8.5rem);
  font-style: italic;
  font-weight: 700;
  line-height: 0.95;
  background: var(--g-sunset);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 16px rgb(255 42 138 / 0.65));
}
.award__title {
  font-size: clamp(1.4rem, 4.4vmin, 2.25rem);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-neon-ink);
  text-shadow: 0 0 14px rgb(25 211 255 / 0.9);
}
.award__detail {
  margin-top: 0.5rem;
  font-size: 0.95rem;
  color: var(--c-muted);
}
@keyframes award-in {
  from {
    opacity: 0;
    transform: scale(0.7);
  }
}
@keyframes award-rays {
  to {
    transform: rotate(1turn);
  }
}
@media (prefers-reduced-motion: reduce) {
  .award,
  .award__rays {
    animation: none;
  }
}
</style>
