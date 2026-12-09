<script setup lang="ts">
import { computed, ref } from 'vue'
import ActivityFeed from './ActivityFeed.vue'
import LivePresence from './LivePresence.vue'
import TableChat from './TableChat.vue'
import SlideOver from '@/components/stage/hud/SlideOver.vue'
import { usePresenceStore } from '@/stores/presence'

/** Chat and group activity in one slide-over. */
const props = withDefaults(defineProps<{ roomId?: string; roomName?: string }>(), { roomId: 'lobby', roomName: 'Lobby' })
const open = defineModel<boolean>('open', { default: false })
const tab = ref<'chat' | 'activity'>('chat')
const presence = usePresenceStore()
const online = computed(() => presence.onlineUsers.map((user) => user.id))
</script>

<template>
  <SlideOver v-model:open="open" :title="props.roomName" :width="420">
    <template #header>
      <LivePresence :user-ids="online" :max="4" size="sm" class="hidden sm:flex" />
    </template>
    <div class="flex h-full min-h-[60dvh] flex-col md:min-h-full">
      <div class="tabs mx-5 mt-1" role="tablist" aria-label="Room">
        <button
          id="social-tab-chat"
          class="tab"
          role="tab"
          :aria-selected="tab === 'chat'"
          aria-controls="social-panel"
          @click="tab = 'chat'"
        >
          Chat
        </button>
        <button
          id="social-tab-activity"
          class="tab"
          role="tab"
          :aria-selected="tab === 'activity'"
          aria-controls="social-panel"
          @click="tab = 'activity'"
        >
          Activity
        </button>
        <span class="ml-auto self-center text-sm text-muted tabular">{{ online.length }} online</span>
      </div>
      <div id="social-panel" role="tabpanel" :aria-labelledby="`social-tab-${tab}`" class="flex min-h-0 flex-1 flex-col">
        <TableChat v-if="tab === 'chat'" :room-id="roomId" :title="`${roomName} chat`" flush class="min-h-0 flex-1" />
        <ActivityFeed v-else flush :limit="30" class="px-5" />
      </div>
    </div>
  </SlideOver>
</template>
