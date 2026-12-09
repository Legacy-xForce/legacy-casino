<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'

/** The "go in" affordance on a room entrance: a brass ring that fills on hover. */
</script>

<template>
  <span class="enter" aria-hidden="true">
    <ArrowRight :size="18" :stroke-width="1.75" />
  </span>
</template>

<style scoped>
.enter {
  display: inline-grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: 999px;
  color: var(--c-accent-hi);
  border: 1px solid color-mix(in oklab, var(--c-accent) 60%, transparent);
  background: rgb(var(--c-scrim) / 0.4);
  transition:
    background-color 0.3s ease,
    color 0.3s ease,
    transform 0.4s var(--ease-out-quint);
}
.entrance:hover .enter,
.entrance:focus-visible .enter {
  color: var(--c-on-accent);
  background: var(--c-accent);
  transform: translateX(3px);
}
</style>
