<script setup lang="ts">
import { computed } from 'vue'
import { getUser } from '@/mock/data'
import Avatar from './Avatar.vue'

const props = withDefaults(defineProps<{ userIds: string[]; max?: number; size?: 'xs' | 'sm' }>(), { max: 4, size: 'xs' })
const shown = computed(() =>
  props.userIds
    .slice(0, props.max)
    .map((id) => getUser(id))
    .filter((user) => !!user),
)
const extra = computed(() => Math.max(0, props.userIds.length - shown.value.length))
</script>

<template>
  <div class="flex items-center" :aria-label="`${userIds.length} players`" role="group">
    <div v-for="user in shown" :key="user!.id" class="-ml-2 rounded-full ring-2 ring-appbg first:ml-0">
      <Avatar :user="user" :size="size" />
    </div>
    <span
      v-if="extra"
      class="-ml-2 grid place-items-center rounded-full bg-surface3 font-semibold text-muted ring-2 ring-appbg tabular"
      :class="size === 'sm' ? 'size-8 text-xs' : 'size-6 text-[0.625rem]'"
    >
      +{{ extra }}
    </span>
  </div>
</template>
