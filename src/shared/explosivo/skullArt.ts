/**
 * Original sugar-skull characters for Esqueleto Explosivo, drawn for this project
 * (see ASSETS.md). One description of each face, as plain path data in a 100×100
 * box, so the 3D tile atlas (Canvas2D) and the 2D board (SVG) show the same art.
 *
 * All pay symbols share one glossy skull and differ by colour plus one prop, so a
 * cluster reads at phone size; the wild is the only face with hair. The skulls
 * have no tile behind them and overlap a little where they stack. Symbol ids are
 * historical and do not name the character.
 */
import type { PaySymbol } from './types'

export type SkullSymbol = PaySymbol | 'wild'

export type ArtPaint =
  | string
  /** A radial gradient in the 100×100 box. */
  | { cx: number; cy: number; r: number; stops: readonly (readonly [number, string])[] }

export interface ArtShape {
  d: string
  fill?: ArtPaint
  stroke?: string
  width?: number
  opacity?: number
}

export interface SkullArt {
  shapes: readonly ArtShape[]
  /** Eye centres, where the tile's own light glows. */
  eyes: readonly (readonly [number, number])[]
  /** Colour of that light. */
  glow: string
}

// ---------------------------------------------------------------------------
// Path helpers

const n = (value: number) => Math.round(value * 100) / 100

function ellipse(cx: number, cy: number, rx: number, ry: number, degrees = 0): string {
  const a = (degrees * Math.PI) / 180
  const dx = Math.cos(a) * rx
  const dy = Math.sin(a) * rx
  const arc = (x: number, y: number) => `A${n(rx)} ${n(ry)} ${n(degrees)} 1 0 ${n(x)} ${n(y)}`
  return `M${n(cx - dx)} ${n(cy - dy)}${arc(cx + dx, cy + dy)}${arc(cx - dx, cy - dy)}Z`
}

const circle = (cx: number, cy: number, r: number) => ellipse(cx, cy, r, r)

/** A ring of petals around a point. */
function petals(
  cx: number,
  cy: number,
  radius: number,
  count: number,
  rx: number,
  ry: number,
  colours: readonly string[],
  stroke?: string,
): ArtShape[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2
    return {
      d: ellipse(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, rx, ry, (angle * 180) / Math.PI),
      fill: colours[i % colours.length]!,
      stroke,
      width: 0.6,
    }
  })
}

function flower(cx: number, cy: number, size: number, petal: string, heart: string, count = 6): ArtShape[] {
  return [
    ...petals(cx, cy, size * 0.62, count, size * 0.55, size * 0.4, [petal], 'rgba(40,8,20,0.45)'),
    { d: circle(cx, cy, size * 0.36), fill: heart, stroke: 'rgba(60,20,0,0.5)', width: 0.6 },
  ]
}

const heart = (x: number, y: number, s: number) =>
  `M${n(x)} ${n(y + s)}C${n(x - s * 1.5)} ${n(y)} ${n(x - s * 0.8)} ${n(y - s)} ${n(x)} ${n(y - s * 0.25)}C${n(x + s * 0.8)} ${n(y - s)} ${n(x + s * 1.5)} ${n(y)} ${n(x)} ${n(y + s)}Z`

const INK = '#1c0d12'

/** The shared skull: round crown, a notch under each cheek, a broad jaw. */
const SKULL =
  'M50 3C25 3 9 21 9 43C9 54 13 61 20.5 65C21.5 68 22.5 70 22.5 73L24 83C26 93 36 97.5 50 97.5S74 93 76 83L77.5 73C77.5 70 78.5 68 79.5 65C87 61 91 54 91 43C91 21 75 3 50 3Z'

interface Tones {
  light: string
  mid: string
  dark: string
  /** The painted decoration. */
  paint: string
}

/** Glazed bone: lit from above, a shaded rim, reflected light and a wet highlight. */
function glaze(d: string, { light, mid, dark }: Tones): ArtShape[] {
  return [
    {
      d,
      fill: {
        cx: 47,
        cy: 28,
        r: 74,
        stops: [
          [0, light],
          [0.42, mid],
          [0.86, mid],
          [1, dark],
        ],
      },
      stroke: dark,
      width: 1.8,
    },
    // Shade under the cheek bones.
    { d: 'M21 65q9 5 15 3M79 65q-9 5-15 3', stroke: dark, width: 2.6, opacity: 0.5 },
    // Light bounced up into the chin.
    { d: 'M32 93q18 6 36 0', stroke: '#ffffff', width: 2.2, opacity: 0.5 },
    {
      d: ellipse(40, 13, 23, 9.5, -12),
      fill: {
        cx: 38,
        cy: 10,
        r: 22,
        stops: [
          [0, 'rgba(255,255,255,0.95)'],
          [0.55, 'rgba(255,255,255,0.45)'],
          [1, 'rgba(255,255,255,0)'],
        ],
      },
    },
    { d: 'M14 40C15 27 22 17 31 12', stroke: '#ffffff', width: 2.6, opacity: 0.75 },
  ]
}

/** A deep round socket ringed with dots, with a small pale pupil. */
function eye(cx: number, cy: number, ring: string, pupil: string, r = 12.4): ArtShape[] {
  return [
    ...petals(cx, cy, r + 3.3, 15, 1.9, 1.9, [ring]),
    { d: circle(cx, cy, r + 0.8), fill: ring },
    {
      d: ellipse(cx, cy, r - 0.6, r),
      fill: {
        cx,
        cy: cy + r * 0.35,
        r: r * 1.5,
        stops: [
          [0, '#3a1c22'],
          [0.55, '#150709'],
          [1, '#050102'],
        ],
      },
    },
    {
      d: circle(cx, cy + 1, 3.5),
      fill: {
        cx,
        cy: cy + 0.4,
        r: 3.6,
        stops: [
          [0, '#ffffff'],
          [0.6, pupil],
          [1, pupil],
        ],
      },
    },
  ]
}

const nose = (): ArtShape => ({
  d: 'M50 60C47.6 60 43.6 65.2 43.8 68.2C44 71.6 48 71.6 50 68.8C52 71.6 56 71.6 56.2 68.2C56.4 65.2 52.4 60 50 60Z',
  fill: INK,
})

/** A wide grin of two rows of teeth; `gaps` are the indexes of missing ones (upper 0–5, lower 6–11). */
function grin(gaps: readonly number[] = []): ArtShape[] {
  const tooth = (x: number, y: number, w: number, h: number): string => {
    const r = 2
    return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}q${r} 0 ${r} ${r}v${n(h - 2 * r)}q0 ${r} ${-r} ${r}h${n(-(w - 2 * r))}q${-r} 0 ${-r} ${-r}v${n(-(h - 2 * r))}q0 ${-r} ${r} ${-r}Z`
  }
  /** How far a tooth `i` of 0–5 hangs below the row's ends. */
  const smile = (i: number) => 3.4 * (1 - ((i - 2.5) / 2.5) ** 2)
  const teeth: ArtShape[] = []
  for (let i = 0; i < 12; i += 1) {
    if (gaps.includes(i)) continue
    const column = i % 6
    const upper = i < 6
    const x = upper ? 27.2 + column * 7.65 : 30.4 + column * 6.6
    const y = upper ? 74.6 + smile(column) * 0.75 : 83.4 + smile(column)
    teeth.push({
      d: tooth(x, y, upper ? 6.9 : 5.9, upper ? 7.6 : 6.2),
      fill: {
        cx: x + 3,
        cy: y + 1.5,
        r: 8,
        stops: [
          [0, '#ffffff'],
          [0.65, '#fff6e4'],
          [1, '#e4cdb0'],
        ],
      },
    })
  }
  return [{ d: 'M24.5 73.5Q50 77 75.5 73.5Q76 84 68 89.5Q60 94.5 50 94.5T32 89.5Q24 84 24.5 73.5Z', fill: INK }, ...teeth]
}

const dots = (points: readonly (readonly [number, number])[], r: number, fill: string): ArtShape[] =>
  points.map(([x, y]) => ({ d: circle(x, y, r), fill }))

/** The painting every pay skull carries: a brow of dots, cheek flowers, a chin mark. */
function trim({ paint }: Tones): ArtShape[] {
  return [
    ...dots(
      [
        [24, 24],
        [29.5, 21],
        [35.5, 20.5],
        [76, 24],
        [70.5, 21],
        [64.5, 20.5],
      ],
      1.7,
      paint,
    ),
    ...petals(17.5, 55, 3, 5, 1.9, 1.5, [paint]),
    ...petals(82.5, 55, 3, 5, 1.9, 1.5, [paint]),
    ...dots(
      [
        [25, 68.5],
        [75, 68.5],
      ],
      1.5,
      paint,
    ),
    { d: 'M44 96q6-4 12 0', stroke: paint, width: 1.8 },
  ]
}

function skull(tones: Tones, pupil: string, extra: readonly ArtShape[], gaps: readonly number[] = []): SkullArt {
  return {
    glow: pupil,
    eyes: [
      [31, 46],
      [69, 46],
    ],
    shapes: [
      ...glaze(SKULL, tones),
      ...trim(tones),
      ...eye(31, 46, tones.paint, pupil),
      ...eye(69, 46, tones.paint, pupil),
      nose(),
      ...grin(gaps),
      ...extra,
    ],
  }
}

// ---------------------------------------------------------------------------
// Characters

/** El Bigotes: sky blue, with an enormous curled moustache. The top pay symbol. */
function moustache(): SkullArt {
  const tones: Tones = { light: '#f1f8ff', mid: '#82b6ff', dark: '#2b4fb8', paint: '#2357d4' }
  return skull(tones, '#d9f0ff', [
    ...flower(50, 19, 8.5, '#2f6ae6', '#d9f0ff', 6),
    {
      d: 'M50 70.5C44 66.5 33 68 26 74C19 80 9 80 6.5 73.5C5 69 8 65.5 11.5 67C9 61.5 1 64 1 73C1 85 15 90 27 85C36 81.5 42 77.5 50 79C58 77.5 64 81.5 73 85C85 90 99 85 99 73C99 64 91 61.5 88.5 67C92 65.5 95 69 93.5 73.5C91 80 81 80 74 74C67 68 56 66.5 50 70.5Z',
      fill: {
        cx: 50,
        cy: 72,
        r: 46,
        stops: [
          [0, '#3566b4'],
          [0.55, '#17336e'],
          [1, '#0a1638'],
        ],
      },
      stroke: '#071030',
      width: 1.2,
    },
    { d: 'M47 73C39 71 33 74 27 78.5M53 73C61 71 67 74 73 78.5', stroke: '#8fc0ff', width: 1.4, opacity: 0.8 },
  ])
}

/** La Rosa: candy pink, a star on the brow and a rose between the teeth. */
function rose(): SkullArt {
  const tones: Tones = { light: '#fff2f8', mid: '#ff93c4', dark: '#c22872', paint: '#d9196f' }
  return skull(tones, '#ffe3f0', [
    { d: 'M50 10.5l2.9 6.4 7 .7-5.3 4.7 1.5 6.9-6.1-3.6-6.1 3.6 1.5-6.9-5.3-4.7 7-.7Z', fill: tones.paint },
    { d: heart(39.5, 30, 2.6), fill: tones.paint },
    { d: heart(60.5, 30, 2.6), fill: tones.paint },
    // Stem across the grin, leaves, then the bloom.
    { d: 'M5 77Q45 89 84 85', stroke: '#14401c', width: 3.2 },
    { d: 'M5 77Q45 89 84 85', stroke: '#3f9a3a', width: 1.4 },
    {
      d: 'M17 80.5C13 73 6 74 5.5 71C12 68 18 72 17 80.5ZM70 86.5C70 94 77 96 78 99C84 94 79 86 70 86.5Z',
      fill: '#2f8a34',
      stroke: '#14401c',
      width: 0.8,
    },
    {
      d: circle(88, 82.5, 10.5),
      fill: {
        cx: 85,
        cy: 79,
        r: 15,
        stops: [
          [0, '#ff5468'],
          [0.55, '#d30f33'],
          [1, '#70041c'],
        ],
      },
      stroke: '#4a0212',
      width: 1.2,
    },
    {
      d: 'M83 81c1-5 9-6 11-1M86 84c-3-4 3-8 6-5 3 4-2 9-7 6M80 84c2 7 12 9 17 2M89 81.5c1.5 0 2 1.8.5 2.4',
      stroke: '#6a0420',
      width: 1.3,
    },
  ])
}

/** El Chimuelo: aqua, curling brow paint and a gap in the grin. */
function gap(): SkullArt {
  const tones: Tones = { light: '#f2fffb', mid: '#72ead2', dark: '#128a86', paint: '#0b7c86' }
  return skull(
    tones,
    '#dcfff4',
    [
      { d: 'M50 28C50 20 50 15 50 11C46 15 45.5 19 50 23C54.5 19 54 15 50 11', fill: tones.paint, stroke: tones.paint, width: 1.4 },
      {
        d: 'M44 27C36 29 32 21 38 18.5C42.5 17 44 22.5 40 23M56 27C64 29 68 21 62 18.5C57.5 17 56 22.5 60 23',
        stroke: tones.paint,
        width: 2.4,
      },
      ...dots(
        [
          [42, 12],
          [58, 12],
          [50, 33],
        ],
        1.8,
        tones.paint,
      ),
    ],
    [2, 8],
  )
}

/** El Rayo: orange, cracked from the crown to the brow. */
function crack(): SkullArt {
  const tones: Tones = { light: '#fff4df', mid: '#ffab4d', dark: '#c4500a', paint: '#c63f08' }
  return skull(tones, '#fff0c8', [
    ...flower(48, 20, 7.5, '#e0560c', '#fff0c8', 8),
    { d: 'M68 5.5L63.5 15L71.5 19L66 28.5L73 25.5L70.5 34L79.5 22.5L73.5 22L78.5 13.5L72.5 13L75 8.5Z', fill: INK },
    { d: 'M63.5 15l-5 1.5M70.5 34l-2 4.5M79.5 22.5l5 2', stroke: INK, width: 1.5 },
  ])
}

/** La Flor: lime, a heart on the brow and a marigold over one temple. */
function marigold(): SkullArt {
  const tones: Tones = { light: '#faffdc', mid: '#ace83e', dark: '#4a8a0c', paint: '#2f8212' }
  return skull(tones, '#f0ffc0', [
    { d: heart(50, 21, 6.8), fill: tones.paint },
    { d: 'M40 28q10 8 20 0', stroke: tones.paint, width: 2 },
    ...flower(18.5, 17, 13.5, '#ff8a14', '#ffc22e', 11),
    ...flower(18.5, 17, 8, '#ffa51e', '#ffd84a', 8),
    ...flower(18.5, 17, 3.8, '#ffc22e', '#a8500a', 6),
  ])
}

/** La Araña: violet, a web spun over the brow with its owner hanging from it. */
function spider(): SkullArt {
  const tones: Tones = { light: '#f8efff', mid: '#b98cff', dark: '#5524b0', paint: '#4f1aa8' }
  return skull(tones, '#eeddff', [
    {
      d: 'M50 5V27M50 5L30 21M50 5L40 26M50 5L60 26M50 5L70 21M36 16q4 4 7 .5 3 5 7 2 4 3 7-2 3 3.5 7-.5M42.5 11q2 2.5 4 .5 1.5 3 3.5 1.5 2 1.5 3.5-1.5 2 2 4-.5',
      stroke: tones.paint,
      width: 1.3,
    },
    { d: 'M50 27v4', stroke: INK, width: 0.9 },
    { d: circle(50, 34, 3.4), fill: INK },
    { d: 'M47 33l-5-3M47 35.5l-5 1.5M53 33l5-3M53 35.5l5 1.5', stroke: INK, width: 1.2 },
  ])
}

/** Explosivo Wild: the lady, with honey-gold hair, blooms, gold earrings and lit eyes. */
function lady(): SkullArt {
  const tones: Tones = { light: '#ffffff', mid: '#f4e4fb', dark: '#a874c4', paint: '#c3178f' }
  const hair = {
    cx: 40,
    cy: 16,
    r: 66,
    stops: [
      [0, '#ffe08a'],
      [0.5, '#ffa319'],
      [1, '#c05604'],
    ],
  } as const
  const face =
    'M50 18C31 18 18 32 18 50C18 59 21.5 65 28 69L30.5 83C32.5 92.5 40 97 50 97S67.5 92.5 69.5 83L72 69C78.5 65 82 59 82 50C82 32 69 18 50 18Z'
  const lashes = 'M24.5 41l-6.5-5M28 36l-4.5-7M33.5 34l-1.5-7M75.5 41l6.5-5M72 36l4.5-7M66.5 34l1.5-7'
  return {
    glow: '#ffd04a',
    eyes: [
      [34.5, 49],
      [65.5, 49],
    ],
    shapes: [
      // Hair behind: a high swept crown with a bun to one side.
      { d: circle(21, 20, 16), fill: hair, stroke: '#8a3a02', width: 1.4 },
      {
        d: 'M50 2C22 2 5 22 6 47C6.5 58 11 66 19 70L24 45L50 20L76 45L81 70C89 66 93.5 58 94 47C95 22 78 2 50 2Z',
        fill: hair,
        stroke: '#8a3a02',
        width: 1.4,
      },
      // Earrings.
      { d: 'M16 66v8M84 66v8', stroke: '#ffd45a', width: 1.8 },
      { d: 'M16 73L7 93H25ZM84 73L75 93H93Z', stroke: '#8a5a04', width: 5 },
      { d: 'M16 73L7 93H25ZM84 73L75 93H93Z', stroke: '#ffd23e', width: 2.8 },
      ...glaze(face, tones),
      // Hairline over the brow.
      {
        d: 'M19 45C20 26 33 16.5 50 18C45 27 32 30 26 36C22.5 39 20.5 42 19 45ZM81 45C80 28 68 18.5 50 18C57 24.5 68 27 74 34C78 37.5 80 41 81 45Z',
        fill: hair,
        stroke: '#8a3a02',
        width: 1,
      },
      { d: 'M15 40C17 22 30 9 47 7M30 11q-14 8-17 24', stroke: '#fff0b8', width: 1.8, opacity: 0.8 },
      ...petals(34.5, 49, 13.6, 11, 3.4, 2.8, ['#e0249c', '#8a2ac8']),
      ...petals(65.5, 49, 13.6, 11, 3.4, 2.8, ['#e0249c', '#8a2ac8']),
      ...[34.5, 65.5].flatMap((cx): ArtShape[] => [
        {
          d: circle(cx, 49, 10.6),
          fill: {
            cx,
            cy: 52,
            r: 16,
            stops: [
              [0, '#4a1a2a'],
              [0.6, '#17040c'],
              [1, '#050102'],
            ],
          },
        },
        {
          d: circle(cx, 49.5, 5),
          fill: {
            cx: cx - 1,
            cy: 48,
            r: 5.4,
            stops: [
              [0, '#ffffff'],
              [0.4, '#ffe66a'],
              [1, '#ff9a0a'],
            ],
          },
        },
      ]),
      { d: lashes, stroke: INK, width: 2.2 },
      { d: 'M50 25l3 5-3 5-3-5Z', fill: tones.paint },
      ...dots(
        [
          [42, 30],
          [58, 30],
          [24.5, 62],
          [75.5, 62],
        ],
        1.9,
        tones.paint,
      ),
      { d: 'M50 62.5c-2 0-4.6 3.8-4.5 6 .2 2.4 3 2.4 4.5.4 1.5 2 4.3 2 4.5-.4.1-2.2-2.5-6-4.5-6Z', fill: INK },
      // Painted lips over the teeth.
      {
        d: 'M33 79c5-6 12-6 17-2.5C55 73 62 73 67 79c-7 13-27 13-34 0Z',
        fill: {
          cx: 50,
          cy: 79,
          r: 19,
          stops: [
            [0, '#ff4f9a'],
            [1, '#9a0a58'],
          ],
        },
        stroke: INK,
        width: 1.4,
      },
      { d: 'M37 79.5q13 3.5 26 0', stroke: '#fff4e4', width: 5 },
      { d: 'M42.5 77.5v5M50 78.5v5.5M57.5 77.5v5', stroke: INK, width: 1 },
      // Blooms in the hair.
      ...flower(78, 21, 13, '#d9143a', '#ff7a8c', 8),
      ...flower(78, 21, 7, '#f0304a', '#ffd23e', 6),
      ...flower(90, 37, 7.5, '#ff7a14', '#ffd23e', 7),
      ...flower(63, 8, 6.5, '#ff7a14', '#ffe066', 7),
    ],
  }
}

export const SKULL_ART: Readonly<Record<SkullSymbol, SkullArt>> = {
  candle: spider(),
  marigold: marigold(),
  tequila: crack(),
  trumpet: gap(),
  guitar: rose(),
  calavera: moustache(),
  wild: lady(),
}
