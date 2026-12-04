<script setup lang="ts">
import { computed } from 'vue'
import Avatar from './Avatar.vue'
import { activityMeta, timeAgo } from './activityMeta'
import { getUser } from '@/mock/data'
import { useActivityStore } from '@/stores/activity'

/**
 * Group activity as a ledger. `compact` shows 8 rows; `flush` drops the panel frame
 * (used inside the drawer).
 */
const props = withDefaults(defineProps<{ compact?: boolean; flush?: boolean; limit?: number }>(), {
  compact: false,
  flush: false,
  limit: undefined,
})
const store = useActivityStore()
const visible = computed(() => store.events.slice(0, props.limit ?? (props.compact ? 8 : 40)))
</script>

<template>
  <section class="flex min-h-0 flex-col" :class="flush ? '' : 'card overflow-hidden'" aria-label="Group activity">
    <header v-if="!flush" class="flex items-baseline justify-between px-4 pb-1 pt-4">
      <h2 class="label-neon">Group activity</h2>
      <span class="flex items-center gap-1.5 text-xs text-muted">
        <span class="live-dot size-1.5 rounded-full bg-win" aria-hidden="true" /> Live
      </span>
    </header>
    <ol class="ledger min-h-0 flex-1 overflow-y-auto" :class="flush ? '' : 'px-4 pb-2'">
      <li v-for="event in visible" :key="event.id" class="flex items-start gap-3 py-3">
        <div class="relative mt-0.5 shrink-0">
          <Avatar :user="getUser(event.userId)" size="sm" />
          <span
            class="absolute -bottom-1 -right-1 grid size-[18px] place-items-center rounded-full border border-line-strong bg-surface"
            :class="activityMeta(event.kind).tone"
            aria-hidden="true"
          >
            <component :is="activityMeta(event.kind).icon" :size="10" />
          </span>
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-sm leading-snug font-medium">{{ event.title }}</p>
          <p class="truncate text-[0.8125rem] text-muted">{{ event.detail }}</p>
        </div>
        <div class="flex shrink-0 flex-col items-end gap-0.5">
          <span v-if="event.multiplier" class="font-display text-base leading-none font-semibold text-gold"
            >{{ event.multiplier }}<span class="ml-px font-sans text-[0.6em] font-medium">×</span></span
          >
          <span class="text-xs text-muted tabular">{{ timeAgo(event.createdAt) }}</span>
        </div>
      </li>
    </ol>
  </section>
</template>
