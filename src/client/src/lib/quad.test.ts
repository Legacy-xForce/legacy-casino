import { describe, expect, it } from 'vitest'
import { quadTransform, type Quad } from './quad'

/** Apply a CSS matrix3d to a point on the z = 0 plane. */
function project(css: string, x: number, y: number) {
  const m = css.slice('matrix3d('.length, -1).split(',').map(Number)
  const w = m[3]! * x + m[7]! * y + m[15]!
  return { x: (m[0]! * x + m[4]! * y + m[12]!) / w, y: (m[1]! * x + m[5]! * y + m[13]!) / w }
}

describe('quadTransform', () => {
  it('puts the box corners on the four points', () => {
    const quad: Quad = [
      { x: 300, y: 50 },
      { x: 780, y: 62 },
      { x: 772, y: 224 },
      { x: 304, y: 236 },
    ]
    const css = quadTransform(480, 176, quad)!
    ;[
      [0, 0],
      [480, 0],
      [480, 176],
      [0, 176],
    ].forEach(([x, y], i) => {
      const point = project(css, x!, y!)
      expect(point.x).toBeCloseTo(quad[i]!.x, 3)
      expect(point.y).toBeCloseTo(quad[i]!.y, 3)
    })
  })

  it('rejects a collapsed quad', () => {
    const p = { x: 1, y: 1 }
    expect(quadTransform(10, 10, [p, p, p, p])).toBeNull()
  })
})
