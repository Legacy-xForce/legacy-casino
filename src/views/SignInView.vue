<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { LogIn } from '@lucide/vue'
import BrandMark from '@/components/BrandMark.vue'
import SynthBackdrop from '@/components/SynthBackdrop.vue'
import { safeReturnPath } from '@/lib/auth/profile'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const auth = useAuthStore()
const busy = ref(false)

async function signIn(switchAccount = false) {
  busy.value = true
  await auth.signIn(safeReturnPath(route.query.redirect), switchAccount)
  // Still here only when it failed, or while the browser is leaving.
  if (auth.error) busy.value = false
}

// Coming back with the browser's Back button restores this page as it was left.
window.addEventListener('pageshow', (event) => event.persisted && (busy.value = false))
</script>

<template>
  <main id="main" class="isolate grid min-h-dvh place-items-center px-4 py-10">
    <SynthBackdrop />
    <div class="card w-full max-w-sm p-8 text-center">
      <div class="flex justify-center"><BrandMark variant="inline" /></div>
      <h1 class="h-neon mx-auto mt-6 w-fit text-[2.25rem]">Casino</h1>
      <p class="mt-2 text-muted">Members only. Play chips, no real money.</p>

      <p class="mt-5 text-sm text-lose" role="alert">{{ auth.error }}</p>

      <button type="button" class="btn btn-primary mt-3 w-full" :disabled="busy" @click="signIn(auth.denied)">
        <LogIn :size="18" />
        {{ auth.denied ? 'Sign in with another account' : 'Sign in with Legacy' }}
      </button>
      <button v-if="!auth.denied" type="button" class="btn btn-quiet mt-1" :disabled="busy" @click="signIn(true)">
        Use a different account
      </button>
    </div>
  </main>
</template>
