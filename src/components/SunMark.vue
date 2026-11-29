<script setup lang="ts">
import { useId } from 'vue'

/**
 * The house motif: a retrowave sunset, a half sun cut by widening gaps over a
 * horizon line. Used on the brand mark, the loader, banners and plaques.
 */
const id = useId()
</script>

<template>
  <svg viewBox="0 0 64 38" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient :id="`${id}-sky`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffe9a8" />
        <stop offset="0.45" style="stop-color: var(--c-sun, #ffb347)" />
        <stop offset="1" style="stop-color: var(--c-accent, #ff6ab5)" />
      </linearGradient>
      <mask :id="`${id}-cuts`">
        <rect width="64" height="38" fill="#fff" />
        <path d="M0 18.5h64v1H0zM0 23h64v1.6H0zM0 27.6h64v2.3H0z" fill="#000" />
      </mask>
    </defs>
    <path d="M6 33a26 26 0 0 1 52 0Z" :fill="`url(#${id}-sky)`" :mask="`url(#${id}-cuts)`" />
    <path d="M1 35.5h62" style="stroke: var(--c-accent-2, #3ddcff)" stroke-width="2" stroke-linecap="round" />
  </svg>
</template>
