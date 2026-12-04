<script setup lang="ts">
/**
 * Free spins left, large, for as long as the feature runs. Beside the cabinet on
 * wide screens; a strip above the controls on tall ones. It reads the numbers the
 * presentation has reached, never ahead of it.
 */
import { computed } from 'vue'

const props = defineProps<{
  /** Spins still to play after the one on screen. */
  left: number
  /** The free spin on screen (1, 2, …), or 0 before the first. */
  spin: number
  /** Wild meter: level reached, wilds collected, wilds per level and levels there are. */
  level: number
  wilds: number
  perLevel: number
  levels: number
}>()

/** Lamps lit towards the next level. */
const lit = computed(() =>
  props.level >= props.levels ? props.perLevel : Math.max(0, Math.min(props.perLevel, props.wilds - props.level * props.perLevel)),
)
const maxed = computed(() => props.level >= props.levels)

const total = computed(() => props.spin + props.left)
const last = computed(() => props.spin > 0 && props.left === 0)
</script>

<template>
  <div class="counter" :class="{ 'is-last': last }" data-testid="free-spins">
    <p class="counter__label">Free spins</p>
    <p class="counter__value">
      <template v-if="last"><strong class="counter__last">Last spin</strong></template>
      <template v-else>
        <strong :key="left" class="counter__count tabular">{{ left }}</strong>
        <span class="counter__unit">left</span>
      </template>
    </p>
    <p class="counter__progress tabular">{{ spin > 0 ? `Spin ${spin} of ${total}` : 'Starting now' }}</p>
    <span class="counter__bar" aria-hidden="true">
      <span :style="{ transform: `scaleX(${total ? spin / total : 0})` }" />
    </span>
    <div class="counter__meter" :class="{ 'is-up': level > 0 }">
      <span class="counter__meter-label">Wild meter</span>
      <span class="counter__lamps" aria-hidden="true">
        <i v-for="lamp in perLevel" :key="lamp" :class="{ 'is-lit': lamp <= lit }" />
      </span>
      <strong class="counter__boost tabular">×{{ 2 ** level }}</strong>
      <span class="sr-only">{{ maxed ? 'Meter full' : `${lit} of ${perLevel} wilds to the next double` }}</span>
    </div>
  </div>
</template>

<style scoped>
.counter {
  position: absolute;
  top: 50%;
  /* Just left of the cabinet, never off the screen. */
  right: min(calc(50% + 47cqh), calc(100% - 14rem));
  display: grid;
  justify-items: center;
  width: 13rem;
  padding: 1rem 1rem 1.1rem;
  border: 2px solid var(--c-neon-cyan);
  border-radius: 18px;
  background: rgb(8 2 20 / 0.86);
  box-shadow:
    0 0 30px -2px rgb(25 211 255 / 0.55),
    inset 0 0 22px rgb(25 211 255 / 0.18);
  text-align: center;
  translate: 0 -50%;
  animation: counter-in 420ms var(--ease-out-quint) both;
}
.counter__label {
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-neon-cyan);
  text-shadow: 0 0 10px rgb(25 211 255 / 0.8);
}
.counter__value {
  display: grid;
  justify-items: center;
  align-content: center;
  min-height: 7.5rem;
}
.counter__count {
  padding-right: 0.08em;
  font-size: 6rem;
  font-style: italic;
  font-weight: 700;
  line-height: 1;
  background: var(--g-sunset);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 12px rgb(255 42 138 / 0.6));
  animation: counter-tick 420ms var(--ease-out-quint);
}
.counter__unit {
  margin-top: -0.25rem;
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-neon-ink);
}
.counter__last {
  font-size: 2.6rem;
  font-style: italic;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-neon-amber);
  text-shadow: 0 0 16px rgb(255 176 46 / 0.7);
}
.counter__progress {
  font-size: 0.875rem;
  color: var(--c-muted);
}
.counter__bar {
  width: 100%;
  height: 5px;
  margin-top: 0.6rem;
  overflow: hidden;
  border-radius: 999px;
  background: rgb(167 123 255 / 0.25);
}
.counter__bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--c-neon-pink), var(--c-neon-amber));
  transform-origin: left;
  transition: transform 300ms var(--ease-out-quint);
}
.counter__meter {
  display: grid;
  grid-template-columns: auto auto;
  justify-content: space-between;
  align-items: center;
  row-gap: 0.3rem;
  width: 100%;
  margin-top: 0.7rem;
  padding-top: 0.6rem;
  border-top: 1px solid rgb(167 123 255 / 0.35);
}
.counter__meter-label {
  grid-column: 1 / -1;
  justify-self: center;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-muted);
}
.counter__lamps {
  display: inline-flex;
  gap: 0.45rem;
}
.counter__lamps i {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: rgb(167 123 255 / 0.22);
  box-shadow: inset 0 0 0 1px rgb(167 123 255 / 0.5);
  transition:
    background-color 220ms,
    box-shadow 220ms;
}
.counter__lamps i.is-lit {
  background: var(--c-neon-amber);
  box-shadow: 0 0 10px 1px rgb(255 176 46 / 0.85);
}
.counter__boost {
  font-size: 1.5rem;
  font-style: italic;
  font-weight: 700;
  line-height: 1;
  color: var(--c-neon-ink);
}
.is-up .counter__boost {
  color: var(--c-neon-amber);
  text-shadow: 0 0 12px rgb(255 176 46 / 0.75);
}

/* Narrow or tall: one strip along the bottom of the free band. */
@container (max-aspect-ratio: 6/5) or (max-width: 767px) {
  .counter {
    top: auto;
    right: auto;
    bottom: 0.5rem;
    left: 50%;
    grid-template-areas:
      'label value meter'
      'progress value meter'
      'bar bar bar';
    grid-template-columns: auto auto auto;
    align-items: center;
    justify-items: start;
    column-gap: 1.25rem;
    width: max-content;
    max-width: calc(100% - 1.5rem);
    padding: 0.55rem 1rem 0.65rem;
    translate: -50% 0;
  }
  .counter__label {
    grid-area: label;
    align-self: end;
    letter-spacing: 0.1em;
    white-space: nowrap;
  }
  .counter__value {
    grid-area: value;
    grid-auto-flow: column;
    align-items: baseline;
    column-gap: 0.4rem;
    min-height: 0;
  }
  .counter__count {
    font-size: 3.25rem;
  }
  .counter__unit {
    margin-top: 0;
  }
  .counter__last {
    font-size: 1.5rem;
  }
  .counter__progress {
    grid-area: progress;
    align-self: start;
  }
  .counter__bar {
    grid-area: bar;
    margin-top: 0.4rem;
  }
  .counter__meter {
    grid-area: meter;
    column-gap: 0.6rem;
    width: auto;
    margin-top: 0;
    padding: 0 0 0 1rem;
    border-top: 0;
    border-left: 1px solid rgb(167 123 255 / 0.35);
  }
  .counter__meter-label {
    letter-spacing: 0.08em;
    white-space: nowrap;
  }
  .counter__lamps {
    gap: 0.3rem;
  }
  .counter__lamps i {
    width: 11px;
    height: 11px;
  }
  .counter__boost {
    font-size: 1.15rem;
  }
}
@keyframes counter-in {
  from {
    opacity: 0;
    scale: 0.7;
  }
}
@keyframes counter-tick {
  from {
    opacity: 0.3;
    transform: scale(1.35);
  }
}
@media (prefers-reduced-motion: reduce) {
  .counter,
  .counter__count {
    animation: none;
  }
  .counter__bar span,
  .counter__lamps i {
    transition: none;
  }
}
</style>
