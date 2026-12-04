<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Send } from '@lucide/vue'
import Avatar from './Avatar.vue'
import { getUser, YOU } from '@/mock/data'
import { useChatStore } from '@/stores/chat'

/** Room chat. `flush` drops the panel frame and header (used inside the drawer). */
const props = withDefaults(defineProps<{ roomId?: string; title?: string; flush?: boolean }>(), {
  roomId: 'lobby',
  title: 'Table chat',
  flush: false,
})
const chat = useChatStore()
const messages = computed(() => chat.messages[props.roomId] ?? [])
const text = ref('')
const box = ref<HTMLElement | null>(null)

function toEnd() {
  nextTick(() => {
    if (box.value) box.value.scrollTop = box.value.scrollHeight
  })
}
function send() {
  if (!text.value.trim()) return
  chat.send(props.roomId, text.value)
  text.value = ''
  toEnd()
}
watch(() => messages.value.length, toEnd)
onMounted(toEnd)

function clock(at: number) {
  return new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <section class="flex min-h-72 flex-col" :class="flush ? '' : 'card overflow-hidden'" :aria-label="title">
    <header v-if="!flush" class="flex items-baseline gap-2 px-4 pb-1 pt-4">
      <h2 class="label-neon">{{ title }}</h2>
      <span class="ml-auto text-xs text-muted tabular">{{ messages.length }} messages</span>
    </header>
    <div ref="box" class="min-h-0 flex-1 space-y-3.5 overflow-y-auto py-3" :class="flush ? 'px-5' : 'px-4'" role="log" aria-live="polite">
      <div v-for="message in messages" :key="message.id" class="flex items-start gap-2.5">
        <Avatar :user="getUser(message.userId)" size="sm" />
        <div class="min-w-0">
          <p class="text-[0.8125rem] leading-tight">
            <span class="font-semibold" :class="message.userId === YOU.id ? 'text-accent' : 'text-ink'">{{
              getUser(message.userId)?.displayName
            }}</span>
            <span class="ml-1.5 text-muted tabular">{{ clock(message.createdAt) }}</span>
          </p>
          <p class="mt-0.5 break-words text-[0.9375rem] leading-snug">{{ message.body }}</p>
        </div>
      </div>
      <p v-if="!messages.length" class="text-sm text-muted">No messages yet. Say hi.</p>
    </div>
    <form class="flex gap-2 border-t border-line p-3" @submit.prevent="send">
      <label class="sr-only" :for="`chat-${roomId}`">Message</label>
      <input
        :id="`chat-${roomId}`"
        v-model="text"
        class="field min-w-0 flex-1 text-[0.9375rem]"
        placeholder="Message the room…"
        maxlength="200"
        autocomplete="off"
      />
      <button class="btn btn-ghost size-11 shrink-0 !p-0" type="submit" :disabled="!text.trim()" aria-label="Send">
        <Send :size="17" />
      </button>
    </form>
  </section>
</template>
