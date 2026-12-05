<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { ExternalLink, LogOut } from '@lucide/vue'
import Avatar from '@/components/Avatar.vue'
import { accountSettingsUrl, authEnabled } from '@/lib/auth/config'
import { useDismiss } from '@/lib/useDismiss'
import { useAuthStore } from '@/stores/auth'
import { useSessionStore } from '@/stores/session'
import { useStandings } from '@/stores/useStandings'

/** Your picture; opens who you are, where you stand and the way out. */
withDefaults(defineProps<{ plate?: boolean }>(), { plate: false })

const auth = useAuthStore()
const session = useSessionStore()
const standings = useStandings()
const you = computed(() => standings.value.find((entry) => entry.user.isYou))

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const panelId = useId()
useDismiss(open, root)
const format = (value: number) => Math.round(value).toLocaleString('en-US')
</script>

<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="hud-icon-btn !text-ink"
      :class="{ 'hud-plate': plate }"
      :aria-expanded="open"
      :aria-controls="panelId"
      aria-label="Your profile"
      title="Your profile"
      @click="open = !open"
    >
      <Avatar :user="session.user" size="sm" />
    </button>

    <Transition name="pop">
      <div
        v-if="open"
        :id="panelId"
        class="profile-panel absolute right-0 top-[calc(100%+8px)] z-50 w-[min(17rem,calc(100vw-2rem))] p-5 text-center"
        role="region"
        aria-label="Profile"
      >
        <div class="flex justify-center"><Avatar :user="session.user" size="xl" /></div>
        <p class="mt-3 truncate font-display text-xl font-semibold">{{ session.user.displayName }}</p>
        <p class="truncate text-sm text-muted">@{{ session.user.username }}<span v-if="session.user.isAdmin"> · Admin</span></p>

        <dl class="mt-4 grid grid-cols-3 border-y border-line py-3">
          <div>
            <dt class="label">Place</dt>
            <dd class="mt-0.5 font-semibold tabular">{{ you?.rank ?? '—' }}</dd>
          </div>
          <div class="border-x border-line">
            <dt class="label">Net worth</dt>
            <dd class="mt-0.5 font-semibold tabular text-accent">{{ format(session.netWorth) }}</dd>
          </div>
          <div>
            <dt class="label">Streak</dt>
            <dd class="mt-0.5 font-semibold tabular">{{ session.loginStreak }}</dd>
          </div>
        </dl>

        <template v-if="authEnabled && auth.profile">
          <a :href="accountSettingsUrl" target="_blank" rel="noopener" class="btn btn-ghost mt-4 w-full text-sm">
            Account settings <ExternalLink :size="14" aria-hidden="true" />
          </a>
          <button type="button" class="btn btn-quiet mt-1 w-full text-sm" title="Signs you out of every Legacy app" @click="auth.signOut()">
            <LogOut :size="16" /> Logout
          </button>
        </template>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.profile-panel {
  color: var(--c-ink);
  background: linear-gradient(180deg, rgb(255 255 255 / 0.03), transparent 120px), var(--c-surface);
  border: 1px solid var(--c-line-strong);
  border-top: 2px solid var(--c-accent);
  border-radius: 6px;
  box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.85);
}
.pop-enter-active,
.pop-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.22s var(--ease-out-quint);
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
