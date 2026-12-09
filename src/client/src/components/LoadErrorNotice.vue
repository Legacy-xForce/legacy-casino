<script setup lang="ts">
import { failedPath } from '@/lib/loadError'

/** A full load fetches the current files, which a retry inside the app would not. */
const reload = () => window.location.assign(failedPath.value!)
</script>

<template>
  <div v-if="failedPath !== null" class="notice" role="alert">
    <p class="font-semibold">That page didn’t load.</p>
    <p class="mt-1 text-sm text-muted">Check your connection, then reload.</p>
    <div class="mt-3 flex justify-center gap-2">
      <button type="button" class="btn btn-primary text-sm" @click="reload">Reload</button>
      <button type="button" class="btn btn-quiet text-sm" @click="failedPath = null">Dismiss</button>
    </div>
  </div>
</template>

<style scoped>
.notice {
  position: fixed;
  left: 50%;
  bottom: calc(5.5rem + env(safe-area-inset-bottom));
  z-index: 90;
  width: min(22rem, calc(100vw - 2rem));
  transform: translateX(-50%);
  padding: 1rem 1.25rem;
  text-align: center;
  color: var(--c-ink);
  background: var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-top: 2px solid var(--c-accent);
  border-radius: 6px;
  box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.85);
}
</style>
