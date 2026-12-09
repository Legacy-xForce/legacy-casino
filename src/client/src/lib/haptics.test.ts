import { describe, expect, it, vi } from 'vitest'
import { haptic } from './haptics'

describe('haptics', () => {
  it('ticks for bets and wins and stays still otherwise', () => {
    const vibrate = vi.fn(() => true)
    const device = { vibrate } as unknown as Navigator
    haptic('chip-place', device)
    haptic('ui-tap', device)
    haptic('lose', device)
    expect(vibrate.mock.calls).toEqual([[[10]]])
  })

  it('does nothing without vibration support', () => {
    expect(() => haptic('win-big', {} as Navigator)).not.toThrow()
  })
})
