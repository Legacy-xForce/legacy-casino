<script setup lang="ts">
import tokens from '@/shared/tokens.json'
import { computed, ref, watch } from 'vue'
import { usePresenceStore } from '@/stores/presence'
import type { User } from '@/types'

const props = withDefaults(defineProps<{ user?: User; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; showOnline?: boolean }>(), {
  size: 'md',
  showOnline: false,
})

const presence = usePresenceStore()
const initials = computed(
  () =>
    props.user?.displayName
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() ?? '?',
)
/** Accounts without a picture answer 404: fall back to initials. */
const broken = ref(false)
watch(
  () => props.user?.avatarUrl,
  () => (broken.value = false),
)
const online = computed(() => (props.user ? presence.isOnline(props.user.id) : false))
const color = computed(() => props.user?.color ?? tokens.data.avatarFallback)
const sizeClass = computed(
  () =>
    ({
      xs: 'size-6 text-[0.625rem]',
      sm: 'size-8 text-[0.75rem]',
      md: 'size-10 text-[0.875rem]',
      lg: 'size-14 text-[1.15rem]',
      xl: 'size-20 text-[1.6rem]',
    })[props.size],
)
</script>

<template>
  <div class="relative inline-flex shrink-0" :title="user?.displayName">
    <div
      class="avatar grid place-items-center rounded-full font-display font-semibold"
      :class="sizeClass"
      :style="{ '--tone': color }"
      aria-hidden="true"
    >
      <img
        v-if="user?.avatarUrl && !broken"
        :src="user.avatarUrl"
        alt=""
        class="size-full rounded-full object-cover"
        @error="broken = true"
      />
      <template v-else>{{ initials }}</template>
    </div>
    <span
      v-if="showOnline"
      class="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-appbg"
      :class="online ? 'bg-win' : 'bg-muted'"
    />
  </div>
</template>

<style scoped>
.avatar {
  color: color-mix(in oklab, var(--tone) 55%, white);
  background: radial-gradient(circle at 35% 30%, color-mix(in oklab, var(--tone) 30%, transparent), transparent 70%), var(--c-surface-2);
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--tone) 55%, transparent),
    0 0 0 1px rgb(0 0 0 / 0.4);
}
</style>
