import { onBeforeUnmount, watch, type Ref } from 'vue'

/** Closes a popover on Escape (returning focus to its button) or a press outside `root`. */
export function useDismiss(open: Ref<boolean>, root: Ref<HTMLElement | null>) {
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    open.value = false
    root.value?.querySelector('button')?.focus()
  }
  function onPointer(event: PointerEvent) {
    if (root.value && !root.value.contains(event.target as Node)) open.value = false
  }
  function stop() {
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerdown', onPointer, true)
  }
  watch(open, (value) => {
    if (!value) return stop()
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer, true)
  })
  onBeforeUnmount(stop)
}
