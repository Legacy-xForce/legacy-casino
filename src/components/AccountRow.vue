<script setup lang="ts">
import { ExternalLink, LogOut } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import { accountSettingsUrl, authEnabled } from '@/lib/auth/config'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'

/** Who is signed in, the way to the account at Legacy Auth, and the way out. */
const auth = useAuthStore()
const session = useSessionStore()
</script>

<template>
  <div v-if="authEnabled && auth.profile" class="mt-4 flex items-center gap-3 border-t border-line pt-4">
    <Avatar :user="session.user" size="sm" />
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-semibold">{{ auth.profile.displayName }}</p>
      <a
        :href="accountSettingsUrl"
        target="_blank"
        rel="noopener"
        class="inline-flex items-center gap-1 whitespace-nowrap text-xs text-accent"
      >
        Account settings <ExternalLink :size="11" aria-hidden="true" />
      </a>
    </div>
    <button
      type="button"
      class="btn btn-ghost whitespace-nowrap !px-3.5 text-sm"
      title="Signs you out of every Legacy app"
      @click="auth.signOut()"
    >
      <LogOut :size="16" /> Sign out
    </button>
  </div>
</template>
