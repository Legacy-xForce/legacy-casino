<!-- The page backdrop: a night sky glow after the lobby's LED wall. Soft edges
     only, so nothing cuts across the content; still, and behind everything. -->
<template>
  <div class="backdrop" aria-hidden="true" />
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(70% 55% at 78% -8%, color-mix(in oklab, var(--c-accent) 24%, transparent), transparent 70%),
    radial-gradient(60% 50% at 8% 4%, color-mix(in oklab, var(--c-accent-2) 13%, transparent), transparent 70%),
    radial-gradient(90% 45% at 50% 112%, color-mix(in oklab, var(--c-accent) 14%, transparent), transparent 70%),
    var(--c-base);
}
</style>
