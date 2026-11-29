<script setup lang="ts">
import Avatar from '@/components/Avatar.vue'
import { ROOMS, type RosterRow } from './useClub'

/** Who is in tonight and where. A room name links to that room. */
defineProps<{ rows: RosterRow[] }>()
</script>

<template>
  <section aria-labelledby="roster-title">
    <div class="flex items-baseline justify-between gap-4">
      <h2 id="roster-title" class="h-display text-[1.75rem]">Tonight</h2>
      <p class="text-sm text-muted tabular">{{ rows.length }} {{ rows.length === 1 ? 'friend' : 'friends' }} in</p>
    </div>
    <ul class="ledger mt-3 border-y border-line">
      <li v-for="row in rows" :key="row.user.id" class="roster-row">
        <Avatar :user="row.user" size="sm" show-online />
        <span class="min-w-0 flex-1 truncate font-medium">{{ row.user.displayName }}</span>
        <RouterLink v-if="row.room" :to="ROOMS[row.room].to" class="roster-row__room">
          {{ ROOMS[row.room].name }}<span v-if="row.detail" class="text-muted not-italic"> · {{ row.detail }}</span>
        </RouterLink>
        <span v-else class="text-sm text-muted">In the lobby</span>
      </li>
      <li v-if="!rows.length" class="py-4 text-sm text-muted">Nobody else is in yet.</li>
    </ul>
  </section>
</template>

<style scoped>
.roster-row {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-height: 52px;
  padding-block: 0.375rem;
}
.roster-row__room {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-family: var(--font-display);
  font-style: italic;
  font-size: 1rem;
  color: var(--c-accent);
  white-space: nowrap;
  text-align: right;
}
.roster-row__room:hover {
  color: var(--c-accent-hi);
  text-decoration: underline;
  text-underline-offset: 4px;
  text-decoration-thickness: 1px;
}
</style>
