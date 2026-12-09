export interface Point {
  x: number
  y: number
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point]

/**
 * The CSS transform that maps a `width` × `height` box (transform-origin 0 0) onto
 * four screen points, in perspective. Null when the quad is degenerate.
 */
export function quadTransform(width: number, height: number, [tl, tr, br, bl]: Quad): string | null {
  const dx1 = tr.x - br.x
  const dy1 = tr.y - br.y
  const dx2 = bl.x - br.x
  const dy2 = bl.y - br.y
  const dx3 = tl.x - tr.x + br.x - bl.x
  const dy3 = tl.y - tr.y + br.y - bl.y
  const det = dx1 * dy2 - dx2 * dy1
  if (Math.abs(det) < 1e-6) return null
  const g = (dx3 * dy2 - dx2 * dy3) / det
  const h = (dx1 * dy3 - dx3 * dy1) / det
  const a = (tr.x - tl.x + g * tr.x) / width
  const b = (bl.x - tl.x + h * bl.x) / height
  const d = (tr.y - tl.y + g * tr.y) / width
  const e = (bl.y - tl.y + h * bl.y) / height
  const matrix = [a, d, 0, g / width, b, e, 0, h / height, 0, 0, 1, 0, tl.x, tl.y, 0, 1]
  return `matrix3d(${matrix.map((value) => Number(value.toFixed(9))).join(',')})`
}
