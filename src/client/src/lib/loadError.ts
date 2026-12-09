import { ref } from 'vue'

/** The page that failed to open (offline, or its files were replaced by a new deploy), else null. */
export const failedPath = ref<string | null>(null)
