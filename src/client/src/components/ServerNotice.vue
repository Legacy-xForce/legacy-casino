<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAccountStore } from '@/stores/account'

/** The casino server could not be reached, or refused: say so, and offer another try. */
const account = useAccountStore()
const dismissed = ref(false)
watch(
  () => account.error,
  (error, was) => {
    if (error && !was) dismissed.value = false
  },
)
</script>

<template>
  <p v-if="account.link === 'offline'" class="link" role="status">Reconnecting to the casino… Tables update again once it’s back.</p>
  <div v-if="account.error && !dismissed" class="notice" role="alert">
    <p class="font-semibold">{{ account.error }}</p>
    <p class="mt-1 text-sm text-muted">
      {{ account.me ? 'Your balance and daily drop may be out of date.' : 'Your chips can’t be shown until it answers. They are safe.' }}
    </p>
    <div class="mt-2 flex justify-center gap-2">
      <button type="button" class="btn btn-primary text-sm" @click="account.load()">Try again</button>
      <button type="button" class="btn btn-quiet text-sm" @click="dismissed = true">Dismiss</button>
    </div>
  </div>
</template>

<style scoped>
.link {
  position: fixed;
  left: 50%;
  bottom: calc(1rem + env(safe-area-inset-bottom));
  z-index: 85;
  transform: translateX(-50%);
  padding: 0.5rem 1rem;
  font-size: 0.875rem;
  color: var(--c-ink);
  background: var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-radius: 999px;
}
.notice {
  position: fixed;
  left: 50%;
  top: calc(4.75rem + env(safe-area-inset-top));
  z-index: 85;
  width: min(24rem, calc(100vw - 2rem));
  transform: translateX(-50%);
  padding: 0.875rem 1.25rem;
  text-align: center;
  color: var(--c-ink);
  background: var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-top: 2px solid var(--c-accent);
  border-radius: 6px;
  box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.85);
}
</style>
