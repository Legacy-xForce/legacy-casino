import { describe, expect, it } from 'vitest'
import { resolveCrazyWheel } from '@/shared/crazytime/bonus'
import { CRAZY_WHEEL_ORDER, FLAPPER_COLORS, FLAPPER_OFFSETS } from '@/shared/crazytime/config'
import { segmentAtFlapper, wheelAngle } from '@/shared/crazytime/wheel'
import { createSeededRng } from '@/shared/rng'

describe('crazy time bonus wheel', () => {
  it('comes to rest with every flapper over the segment the round read, on every spin', () => {
    for (let n = 0; n < 500; n += 1) {
      for (const spin of resolveCrazyWheel(createSeededRng(`door-${n}`), `r${n}`).spins) {
        const angle = wheelAngle(spin.spin, spin.spin.durationMs)
        for (const name of FLAPPER_COLORS) {
          const segment = segmentAtFlapper(angle, FLAPPER_OFFSETS[name])
          expect(segment).toBe(spin.reads[name].segment)
          expect(CRAZY_WHEEL_ORDER[segment]).toBe(spin.reads[name].value)
        }
      }
    }
  })
})
