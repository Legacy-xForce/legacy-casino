import { reactive } from 'vue'
import { sfx, type SfxName } from '@/audio'
import { haptic } from '@/lib/haptics'

/**
 * App-wide HUD state shared by App.vue, GameShell and the sound toggle.
 * Plain reactive object, not a store: it holds UI chrome state only.
 */
const MUTE_KEY = 'lc-muted'

function storedMute(): boolean | null {
  try {
    const value = localStorage.getItem(MUTE_KEY)
    return value === null ? null : value === '1'
  } catch {
    return null
  }
}

const initialMute = storedMute()
if (initialMute !== null) sfx.setMuted(initialMute)

export const shell = reactive({
  /** Chat + activity slide-over. */
  socialOpen: false,
  /** Number of mounted GameShells; App hides its fallback overlay while > 0. */
  gameShells: 0,
  muted: initialMute ?? sfx.muted,
  musicMuted: sfx.musicMuted,
})

export function setMusicMuted(muted: boolean) {
  shell.musicMuted = muted
  sfx.setMusicMuted(muted)
}

export function setMuted(muted: boolean) {
  shell.muted = muted
  sfx.setMuted(muted)
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    /* storage unavailable: keep the in-memory value */
  }
}

let unlocked = false
/** Browsers only allow audio after a gesture. Idempotent. */
export function installAudioUnlock() {
  if (unlocked || typeof window === 'undefined') return
  const unlock = () => {
    if (unlocked) return
    unlocked = true
    sfx.unlock()
    window.removeEventListener('pointerdown', unlock, true)
    window.removeEventListener('keydown', unlock, true)
  }
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('keydown', unlock, true)
}

/** Play a UI sound, with a haptic tick where it has one; safe to call before unlock. */
export function tap(name: SfxName = 'ui-tap') {
  sfx.play(name)
  haptic(name)
}
