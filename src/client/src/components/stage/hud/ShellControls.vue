<script setup lang="ts">
import { MessagesSquare } from '@lucide/vue'
import AppSwitcher from '@/components/AppSwitcher.vue'
import ProfileButton from '@/components/ProfileButton.vue'
import WalletPill from '@/components/WalletPill.vue'
import { usePresenceStore } from '@/stores/presence'
import SoundToggle from './SoundToggle.vue'
import { shell, tap } from './shell'

/** Balance, sound and the chat/activity drawer toggle, as plates over the stage. */
const presence = usePresenceStore()

function toggleSocial() {
  shell.socialOpen = !shell.socialOpen
  tap()
}
</script>

<template>
  <div class="flex items-center gap-1.5">
    <WalletPill plate />
    <SoundToggle />
    <button
      type="button"
      class="hud-icon-btn hud-plate relative"
      :aria-expanded="shell.socialOpen"
      aria-haspopup="dialog"
      :aria-label="`Chat and activity, ${presence.onlineUsers.length} online`"
      title="Chat and activity"
      @click="toggleSocial"
    >
      <MessagesSquare :size="19" />
      <span
        class="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[0.6875rem] font-semibold text-on-accent tabular"
        aria-hidden="true"
      >
        {{ presence.onlineUsers.length }}
      </span>
    </button>
    <ProfileButton plate />
    <AppSwitcher current="casino" />
  </div>
</template>
