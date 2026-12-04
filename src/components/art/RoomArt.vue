<script setup lang="ts">
import { computed, useId } from 'vue'
import ArtCard from './ArtCard.vue'
import ArtChips from './ArtChips.vue'

/**
 * Drawn stand-ins for the 3D room stills. 800×500, composed so the subject stays
 * centred when the tile crops the sides (preserveAspectRatio slice).
 */
const props = defineProps<{ room: 'slots' | 'blackjack' | 'poker' | 'crazy' }>()
const id = useId()
const u = (name: string) => `url(#${id}-${name})`
const ref_ = (name: string) => `${id}-${name}`

const BRASS = '#d0aa64'
const BRASS_HI = '#f0d595'
const IVORY = '#efe4cc'
const CHIP = {
  red: { body: '#7d1f2a', edge: '#4c1018', spot: IVORY },
  green: { body: '#17523f', edge: '#0b3326', spot: IVORY },
  black: { body: '#1f1b16', edge: '#080706', spot: BRASS },
  ivory: { body: '#e7dcc4', edge: '#a89a7c', spot: '#7a2430' },
  brass: { body: '#c69c52', edge: '#7e5f2c', spot: '#1b1814' },
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const
}
function rays(cx: number, cy: number, r0: number, r1: number, count: number, from = 180, to = 360) {
  return Array.from({ length: count }, (_, i) => {
    const deg = from + ((to - from) * i) / (count - 1)
    const [x1, y1] = polar(cx, cy, r0, deg)
    const [x2, y2] = polar(cx, cy, i % 2 ? r1 * 0.86 : r1, deg)
    return { x1, y1, x2, y2, long: i % 2 === 0 }
  })
}

/* ── slots: Esqueleto Explosivo, 5×5 cluster grid (original drawing) ── */
type Tile = 'm' | 't' | 'r' | 'g' | 'v' | 'w'
const SKULL: Record<Exclude<Tile, 'w'>, string> = { m: '#e9a23b', t: '#2fb3a8', r: '#d2456b', g: '#5cae4e', v: '#8d63d6' }
const GRID: Tile[][] = [
  ['m', 'r', 'g', 'v', 'm'],
  ['g', 't', 't', 'm', 'r'],
  ['v', 't', 'w', 't', 'g'],
  ['r', 'm', 't', 'v', 'm'],
  ['m', 'g', 'r', 'g', 'v'],
]
/** Cells of the winning cluster (turquoise plus the wild). */
const CLUSTER = new Set(['1,1', '1,2', '2,1', '2,2', '2,3', '3,2'])
const cellX = (c: number) => 308 + c * 46
const cellY = (r: number) => 214 + r * 38
const LADDER = ['1×', '2×', '4×', '8×', '16×', '32×']
const BURST = Array.from({ length: 24 }, (_, i) => {
  const r = i % 2 ? 8 : 18
  const a = (i / 24) * Math.PI * 2
  return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`
}).join(' ')
const crownRays = rays(400, 176, 36, 122, 17)
const wallRays = rays(400, 176, 160, 640, 41)
const crownBulbs = Array.from({ length: 15 }, (_, i) => polar(400, 176, 131, 180 + (180 * (i + 0.5)) / 15))

/* ── blackjack ── */
const bjSpots = [154, 122, 90, 58, 26].map((deg) => polar(400, 90, 292, deg))

/* ── poker ── */
const seatPlates = [200, 245, 295, 340, 25, 155].map((deg) => polar(400, 282, 340, deg))
const holeCards = [205, 270, 335].map((deg) => polar(400, 282, 232, deg))

/* ── crazy wheel ── */
const SEG = {
  one: '#1f5fae',
  two: '#e0a526',
  five: '#c2306a',
  ten: '#6a3cc2',
  coin: '#1c9aa6',
  hunt: '#2e9a4e',
  pach: '#d9622b',
  crazy: '#b3122b',
}
const wheel = computed(() => {
  if (props.room !== 'crazy') return []
  const counts: [keyof typeof SEG, number, string][] = [
    ['one', 21, '1'],
    ['two', 13, '2'],
    ['five', 7, '5'],
    ['ten', 4, '10'],
    ['coin', 4, ''],
    ['hunt', 2, ''],
    ['pach', 2, ''],
    ['crazy', 1, ''],
  ]
  const entries = counts.flatMap(([type, count, label], t) =>
    Array.from({ length: count }, (_, j) => ({ type, label, p: ((j + 0.5) * 54) / count + t * 0.013 })),
  )
  entries.sort((a, b) => a.p - b.p)
  const s = 360 / 54
  const cx = 400
  const cy = 330
  return entries.map((entry, k) => {
    const a0 = -90 - s / 2 + k * s + s * 3
    const a1 = a0 + s
    const [x0, y0] = polar(cx, cy, 236, a0)
    const [x1, y1] = polar(cx, cy, 236, a1)
    const [x2, y2] = polar(cx, cy, 94, a1)
    const [x3, y3] = polar(cx, cy, 94, a0)
    const mid = a0 + s / 2
    const [tx, ty] = polar(cx, cy, 206, mid)
    const [px, py] = polar(cx, cy, 241, a0)
    const [lx0, ly0] = polar(cx, cy, 94, a0)
    const [lx1, ly1] = polar(cx, cy, 238, a0)
    return {
      d: `M ${x0} ${y0} A 236 236 0 0 1 ${x1} ${y1} L ${x2} ${y2} A 94 94 0 0 0 ${x3} ${y3} Z`,
      fill: SEG[entry.type],
      label: entry.label,
      dark: entry.type === 'two',
      bonus: !entry.label,
      tx,
      ty,
      rot: mid + 90,
      peg: [px, py] as const,
      line: [lx0, ly0, lx1, ly1] as const,
    }
  })
})
const rimBulbs = Array.from({ length: 54 }, (_, i) => polar(400, 330, 247, i * (360 / 54)))
const hubRays = rays(400, 330, 30, 82, 36, 0, 360)
const beams = [
  { d: 'M 60 -10 L 110 -10 L 330 520 L -80 520 Z', c: '#d94bd0' },
  { d: 'M 700 -10 L 750 -10 L 900 520 L 480 520 Z', c: '#3fc4e8' },
  { d: 'M 250 -10 L 280 -10 L 420 520 L 150 520 Z', c: '#e0a526' },
  { d: 'M 530 -10 L 560 -10 L 660 520 L 380 520 Z', c: '#d94bd0' },
]
</script>

<template>
  <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" class="room-art block h-full w-full">
    <defs>
      <linearGradient :id="ref_('brassV')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :stop-color="BRASS_HI" />
        <stop offset="0.5" :stop-color="BRASS" />
        <stop offset="1" stop-color="#6e5326" />
      </linearGradient>
      <linearGradient :id="ref_('brassH')" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#6e5326" />
        <stop offset="0.35" :stop-color="BRASS_HI" />
        <stop offset="0.6" :stop-color="BRASS" />
        <stop offset="1" stop-color="#6e5326" />
      </linearGradient>
      <linearGradient :id="ref_('lacquer')" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#0b0908" />
        <stop offset="0.28" stop-color="#241e18" />
        <stop offset="0.36" stop-color="#15110e" />
        <stop offset="1" stop-color="#0a0807" />
      </linearGradient>
      <radialGradient :id="ref_('pool')" cx="50%" cy="34%" r="62%">
        <stop offset="0" stop-color="#ffd79a" stop-opacity="0.26" />
        <stop offset="0.55" stop-color="#ffb866" stop-opacity="0.06" />
        <stop offset="1" stop-color="#000" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="ref_('vignette')" cx="50%" cy="45%" r="75%">
        <stop offset="0.55" stop-color="#000" stop-opacity="0" />
        <stop offset="1" stop-color="#000" stop-opacity="0.85" />
      </radialGradient>
      <radialGradient :id="ref_('felt')" cx="50%" cy="38%" r="70%">
        <stop offset="0" stop-color="#21775a" />
        <stop offset="0.45" stop-color="#124634" />
        <stop offset="1" stop-color="#061a13" />
      </radialGradient>
      <linearGradient :id="ref_('reel')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2c261e" />
        <stop offset="0.22" stop-color="#d9cfb8" />
        <stop offset="0.5" stop-color="#f7f0df" />
        <stop offset="0.78" stop-color="#d9cfb8" />
        <stop offset="1" stop-color="#2c261e" />
      </linearGradient>
      <linearGradient :id="ref_('reelShade')" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#000" stop-opacity="0.7" />
        <stop offset="0.3" stop-color="#000" stop-opacity="0.05" />
        <stop offset="0.7" stop-color="#000" stop-opacity="0.05" />
        <stop offset="1" stop-color="#000" stop-opacity="0.7" />
      </linearGradient>
      <radialGradient :id="ref_('crownGlow')" cx="50%" cy="100%" r="100%">
        <stop offset="0" stop-color="#ffcf7a" stop-opacity="0.55" />
        <stop offset="0.7" stop-color="#ff9e3d" stop-opacity="0.08" />
        <stop offset="1" stop-color="#000" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="ref_('leather')" cx="50%" cy="35%" r="65%">
        <stop offset="0" stop-color="#7a242c" />
        <stop offset="1" stop-color="#2e0b0f" />
      </radialGradient>
      <radialGradient :id="ref_('hub')" cx="40%" cy="35%" r="70%">
        <stop offset="0" stop-color="#2a231c" />
        <stop offset="1" stop-color="#070605" />
      </radialGradient>
      <radialGradient :id="ref_('segShade')" cx="50%" cy="50%" r="50%">
        <stop offset="0.38" stop-color="#000" stop-opacity="0.55" />
        <stop offset="0.75" stop-color="#000" stop-opacity="0" />
        <stop offset="1" stop-color="#fff" stop-opacity="0.12" />
      </radialGradient>
      <radialGradient :id="ref_('halo')" cx="50%" cy="50%" r="50%">
        <stop offset="0.82" stop-color="#ffb347" stop-opacity="0.35" />
        <stop offset="1" stop-color="#ffb347" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="ref_('led')" x1="0" y1="0" x2="1" y2="0.4">
        <stop offset="0" stop-color="#d94bd0" />
        <stop offset="0.5" stop-color="#3a2cc9" />
        <stop offset="1" stop-color="#3fc4e8" />
      </linearGradient>
      <pattern :id="ref_('dots')" width="11" height="11" patternUnits="userSpaceOnUse">
        <circle cx="5.5" cy="5.5" r="1.7" fill="#fff" />
      </pattern>
      <linearGradient v-for="(b, i) in beams" :id="ref_(`beam${i}`)" :key="i" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :stop-color="b.c" stop-opacity="0.55" />
        <stop offset="1" :stop-color="b.c" stop-opacity="0" />
      </linearGradient>
    </defs>

    <!-- ═════════════ SLOTS ═════════════ -->
    <g v-if="room === 'slots'">
      <rect width="800" height="500" fill="#080605" />
      <g :stroke="BRASS" stroke-width="1.2" opacity="0.09">
        <line v-for="(r, i) in wallRays" :key="i" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" />
      </g>
      <rect width="800" height="500" :fill="u('pool')" />
      <rect y="448" width="800" height="52" fill="#0d0a08" />
      <line x1="0" y1="448" x2="800" y2="448" stroke="#2a2219" />
      <!-- floor reflection -->
      <rect x="262" y="452" width="276" height="48" fill="#1a1510" opacity="0.5" />
      <ellipse cx="400" cy="452" rx="220" ry="12" fill="#000" opacity="0.7" />

      <!-- cabinet body -->
      <rect x="262" y="170" width="276" height="282" :fill="u('lacquer')" />
      <rect x="256" y="170" width="9" height="282" :fill="u('brassV')" />
      <rect x="535" y="170" width="9" height="282" :fill="u('brassV')" />

      <!-- crown -->
      <path d="M 262 176 A 138 138 0 0 1 538 176 Z" fill="#120e0b" />
      <path d="M 262 176 A 138 138 0 0 1 538 176 Z" :fill="u('crownGlow')" />
      <g :stroke="BRASS_HI" stroke-width="2.2" stroke-linecap="round">
        <line v-for="(r, i) in crownRays" :key="i" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" :opacity="r.long ? 0.95 : 0.55" />
      </g>
      <path d="M 364 176 A 36 36 0 0 1 436 176" fill="none" :stroke="BRASS" stroke-width="2" />
      <path d="M 374 176 A 26 26 0 0 1 426 176 Z" :fill="u('brassV')" />
      <path d="M 258 176 A 142 142 0 0 1 542 176" fill="none" :stroke="u('brassH')" stroke-width="7" />
      <g v-for="(b, i) in crownBulbs" :key="`b${i}`">
        <circle :cx="b[0]" :cy="b[1]" r="7" fill="#ffcf7a" opacity="0.22" />
        <circle :cx="b[0]" :cy="b[1]" r="2.8" fill="#fff1cf" />
      </g>
      <rect x="256" y="172" width="288" height="8" :fill="u('brassH')" />

      <!-- multiplier ladder -->
      <g v-for="(m, i) in LADDER" :key="`l${i}`" :transform="`translate(${318 + i * 33} 150)`">
        <rect
          x="-14"
          y="-10"
          width="28"
          height="18"
          rx="3"
          :fill="i === 3 ? u('brassV') : '#120e0b'"
          :stroke="BRASS"
          stroke-width="1"
          :opacity="i > 3 ? 0.55 : 1"
        />
        <text
          y="3.5"
          text-anchor="middle"
          font-size="10"
          font-weight="700"
          :fill="i === 3 ? '#1a1207' : BRASS_HI"
          style="font-family: var(--font-sans)"
        >
          {{ m }}
        </text>
      </g>

      <!-- 5×5 grid -->
      <rect x="280" y="192" width="240" height="194" rx="5" fill="#050404" :stroke="u('brassH')" stroke-width="4" />
      <g v-for="(row, r) in GRID" :key="`gr${r}`">
        <g v-for="(t, c) in row" :key="c" :transform="`translate(${cellX(c)} ${cellY(r)})`">
          <rect
            x="-21"
            y="-17"
            width="42"
            height="34"
            rx="4"
            :fill="CLUSTER.has(`${r},${c}`) ? '#1f1a12' : '#15110d'"
            :stroke="CLUSTER.has(`${r},${c}`) ? BRASS_HI : '#2c241b'"
            :stroke-width="CLUSTER.has(`${r},${c}`) ? 1.6 : 1"
          />
          <g v-if="t === 'w'">
            <polygon :points="BURST" fill="#ffcf7a" opacity="0.35" transform="scale(1.25)" />
            <polygon :points="BURST" fill="#ffb347" />
            <circle r="6" fill="#7d1f2a" />
            <circle r="2.4" fill="#fff1cf" />
          </g>
          <g v-else :opacity="CLUSTER.has(`${r},${c}`) ? 1 : 0.82">
            <path d="M -11 -1 A 11 11 0 1 1 11 -1 L 9 8 Q 0 12.5 -9 8 Z" :fill="IVORY" />
            <circle cx="-4.6" cy="-1.5" r="4" :fill="SKULL[t]" />
            <circle cx="4.6" cy="-1.5" r="4" :fill="SKULL[t]" />
            <circle cx="-4.6" cy="-1.5" r="1.9" fill="#120d0a" />
            <circle cx="4.6" cy="-1.5" r="1.9" fill="#120d0a" />
            <polygon points="-1.5,4.2 1.5,4.2 0,1.8" fill="#120d0a" />
            <path d="M -5.5 7.6 H 5.5 M -2.8 6.3 V 9.6 M 0 6.3 V 10 M 2.8 6.3 V 9.6" stroke="#120d0a" stroke-width="0.8" fill="none" />
            <circle cy="-9" r="1.6" :fill="SKULL[t]" />
          </g>
        </g>
      </g>
      <rect x="284" y="196" width="232" height="186" fill="none" stroke="#ffcf7a" stroke-opacity="0.08" stroke-width="6" />

      <!-- button deck -->
      <polygon points="268,388 532,388 552,418 248,418" fill="#2a231b" />
      <line x1="268" y1="388" x2="532" y2="388" :stroke="BRASS" stroke-width="2" />
      <rect x="248" y="418" width="304" height="6" :fill="u('brassH')" />
      <ellipse cx="300" cy="403" rx="13" ry="5" fill="#7d1f2a" />
      <ellipse cx="336" cy="403" rx="13" ry="5" fill="#17523f" />
      <ellipse cx="372" cy="403" rx="13" ry="5" :fill="IVORY" opacity="0.85" />
      <ellipse cx="470" cy="406" rx="34" ry="11" fill="#5a431d" />
      <ellipse cx="470" cy="402" rx="34" ry="11" :fill="u('brassV')" />
      <ellipse cx="462" cy="399" rx="16" ry="4" fill="#fff" opacity="0.35" />
      <!-- lower panel fan inlay -->
      <g :stroke="BRASS" stroke-width="1.4" opacity="0.55">
        <line v-for="(r, i) in rays(400, 450, 14, 22 + 20, 13)" :key="`lp${i}`" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" />
      </g>
      <rect width="800" height="500" :fill="u('vignette')" />
    </g>

    <!-- ═════════════ BLACKJACK ═════════════ -->
    <g v-else-if="room === 'blackjack'">
      <rect width="800" height="500" fill="#060504" />
      <path d="M 40 90 A 360 380 0 0 0 760 90 Z" :fill="u('felt')" />
      <rect width="800" height="500" :fill="u('pool')" />
      <!-- printed layout -->
      <path :id="ref_('arc1')" d="M 170 108 A 230 142 0 0 0 630 108" fill="none" />
      <path :id="ref_('arc2')" d="M 226 108 A 174 100 0 0 0 574 108" fill="none" />
      <path d="M 120 108 A 280 186 0 0 0 680 108" fill="none" :stroke="IVORY" stroke-opacity="0.28" stroke-width="1.2" />
      <text
        font-size="25"
        font-style="italic"
        font-weight="600"
        letter-spacing="3"
        :fill="IVORY"
        fill-opacity="0.62"
        style="font-family: var(--font-display)"
      >
        <textPath :href="`#${ref_('arc1')}`" startOffset="50%" text-anchor="middle">Blackjack pays 3 to 2</textPath>
      </text>
      <text font-size="11.5" font-weight="500" letter-spacing="2.5" :fill="IVORY" fill-opacity="0.42">
        <textPath :href="`#${ref_('arc2')}`" startOffset="50%" text-anchor="middle">
          DEALER STANDS ON ALL 17 · INSURANCE PAYS 2 TO 1
        </textPath>
      </text>
      <!-- betting spots -->
      <ellipse
        v-for="(p, i) in bjSpots"
        :key="`s${i}`"
        :cx="p[0]"
        :cy="p[1]"
        rx="34"
        ry="21"
        fill="none"
        :stroke="IVORY"
        stroke-opacity="0.4"
        stroke-width="1.5"
      />
      <!-- rail -->
      <path d="M 40 90 A 360 380 0 0 0 760 90" fill="none" stroke="#3a0e13" stroke-width="44" />
      <path d="M 40 90 A 360 380 0 0 0 760 90" fill="none" :stroke="u('leather')" stroke-width="38" />
      <path d="M 26 90 A 374 394 0 0 0 774 90" fill="none" stroke="#fff" stroke-opacity="0.07" stroke-width="2" />
      <path d="M 60 90 A 340 360 0 0 0 740 90" fill="none" :stroke="BRASS" stroke-width="2.4" />
      <!-- dealer side -->
      <rect x="0" y="0" width="800" height="92" fill="#0a0807" />
      <rect x="0" y="88" width="800" height="5" :fill="u('brassH')" />
      <rect x="292" y="52" width="216" height="42" rx="3" fill="#120f0c" :stroke="BRASS" stroke-width="1.5" />
      <g
        v-for="(c, i) in [
          '#e7dcc4',
          '#e7dcc4',
          '#7d1f2a',
          '#7d1f2a',
          '#7d1f2a',
          '#17523f',
          '#17523f',
          '#17523f',
          '#1f1b16',
          '#1f1b16',
          '#c69c52',
          '#c69c52',
        ]"
        :key="`rk${i}`"
      >
        <rect :x="299 + i * 17" y="58" width="14" height="32" rx="6" :fill="c" />
        <rect :x="299 + i * 17" y="58" width="14" height="32" rx="6" fill="none" stroke="#000" stroke-opacity="0.35" />
      </g>
      <!-- shoe -->
      <polygon points="610,58 700,58 712,104 600,104" fill="#1b1612" :stroke="BRASS" stroke-width="1.5" />
      <rect x="614" y="96" width="42" height="12" rx="2" fill="#6b1f26" />
      <!-- dealer hand -->
      <ArtCard :x="374" :y="146" :w="50" back :rotate="-3" :tilt="0.9" />
      <ArtCard :x="428" :y="144" :w="50" rank="7" suit="clubs" :rotate="4" :tilt="0.9" />
      <!-- players -->
      <ArtChips :x="bjSpots[2]![0]" :y="bjSpots[2]![1] + 6" :count="6" :r="19" v-bind="CHIP.green" />
      <ArtCard :x="380" :y="318" :w="58" rank="A" suit="spades" :rotate="-8" :tilt="0.92" />
      <ArtCard :x="416" :y="314" :w="58" rank="K" suit="hearts" :rotate="6" :tilt="0.92" />
      <ArtChips :x="bjSpots[1]![0]" :y="bjSpots[1]![1] + 6" :count="3" :r="19" v-bind="CHIP.red" />
      <ArtCard :x="bjSpots[1]![0] + 14" :y="bjSpots[1]![1] - 62" :w="50" rank="9" suit="diamonds" :rotate="-14" :tilt="0.92" />
      <ArtCard :x="bjSpots[1]![0] + 38" :y="bjSpots[1]![1] - 58" :w="50" rank="8" suit="clubs" :rotate="-4" :tilt="0.92" />
      <ArtChips :x="bjSpots[3]![0]" :y="bjSpots[3]![1] + 6" :count="4" :r="19" v-bind="CHIP.black" />
      <ArtChips :x="bjSpots[3]![0] + 26" :y="bjSpots[3]![1] + 14" :count="2" :r="19" v-bind="CHIP.ivory" />
      <rect width="800" height="500" :fill="u('vignette')" />
    </g>

    <!-- ═════════════ POKER ═════════════ -->
    <g v-else-if="room === 'poker'">
      <rect width="800" height="500" fill="#050404" />
      <ellipse cx="412" cy="304" rx="384" ry="196" fill="#000" opacity="0.7" />
      <ellipse cx="400" cy="282" rx="362" ry="180" :fill="u('leather')" />
      <ellipse cx="400" cy="278" rx="352" ry="171" fill="none" stroke="#fff" stroke-opacity="0.08" stroke-width="2" />
      <ellipse cx="400" cy="282" rx="324" ry="153" fill="none" :stroke="u('brassH')" stroke-width="4" />
      <ellipse cx="400" cy="282" rx="319" ry="149" :fill="u('felt')" />
      <ellipse cx="400" cy="282" rx="246" ry="104" fill="none" :stroke="IVORY" stroke-opacity="0.16" stroke-width="1.2" />
      <g :stroke="BRASS" stroke-opacity="0.18" stroke-width="1.2">
        <line v-for="(r, i) in rays(400, 230, 18, 46, 13)" :key="`pf${i}`" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" />
      </g>
      <rect width="800" height="500" :fill="u('pool')" />
      <!-- board -->
      <ArtCard :x="284" :y="268" :w="50" rank="A" suit="spades" :tilt="0.82" />
      <ArtCard :x="342" :y="268" :w="50" rank="K" suit="diamonds" :tilt="0.82" />
      <ArtCard :x="400" :y="268" :w="50" rank="Q" suit="spades" :tilt="0.82" />
      <ArtCard :x="458" :y="268" :w="50" rank="J" suit="clubs" :tilt="0.82" />
      <ArtCard :x="516" :y="268" :w="50" back :tilt="0.82" />
      <!-- pot -->
      <ArtChips :x="372" :y="345" :count="7" :r="16" v-bind="CHIP.black" />
      <ArtChips :x="404" :y="350" :count="4" :r="16" v-bind="CHIP.red" />
      <ArtChips :x="432" :y="342" :count="5" :r="16" v-bind="CHIP.green" />
      <ellipse cx="540" cy="338" rx="15" ry="9" fill="#000" opacity="0.4" />
      <ellipse cx="538" cy="334" rx="15" ry="9" :fill="IVORY" />
      <text x="538" y="338.5" text-anchor="middle" font-size="12" font-weight="700" fill="#15120e" style="font-family: var(--font-display)">
        D
      </text>
      <!-- opponents -->
      <g v-for="(p, i) in holeCards" :key="`h${i}`">
        <ArtCard :x="p[0] - 9" :y="p[1]" :w="30" back :rotate="-8" :tilt="0.8" />
        <ArtCard :x="p[0] + 9" :y="p[1]" :w="30" back :rotate="8" :tilt="0.8" />
      </g>
      <!-- your hand -->
      <ArtCard :x="384" :y="402" :w="48" rank="A" suit="clubs" :rotate="-7" :tilt="0.9" />
      <ArtCard :x="416" :y="400" :w="48" rank="A" suit="hearts" :rotate="6" :tilt="0.9" />
      <!-- brass nameplates on the rail -->
      <g v-for="(p, i) in seatPlates" :key="`n${i}`">
        <rect :x="p[0] - 27" :y="p[1] - 7" width="54" height="14" rx="2" :fill="u('brassV')" />
        <rect :x="p[0] - 18" :y="p[1] - 1.5" width="36" height="3" rx="1" fill="#3a2a10" opacity="0.6" />
      </g>
      <rect width="800" height="500" :fill="u('vignette')" />
    </g>

    <!-- ═════════════ CRAZY ═════════════ -->
    <g v-else>
      <rect width="800" height="500" fill="#06040b" />
      <rect width="800" height="500" :fill="u('dots')" opacity="0.5" />
      <rect width="800" height="500" :fill="u('led')" style="mix-blend-mode: multiply" />
      <rect width="800" height="500" fill="#06040b" opacity="0.35" />
      <path v-for="(b, i) in beams" :key="`bm${i}`" :d="b.d" :fill="u(`beam${i}`)" style="mix-blend-mode: screen" />
      <circle cx="400" cy="330" r="290" :fill="u('halo')" />
      <!-- rim -->
      <circle cx="400" cy="330" r="256" fill="#3a2a10" />
      <circle cx="400" cy="330" r="253" :fill="u('brassV')" />
      <circle cx="400" cy="330" r="238" fill="#0a0807" />
      <g v-for="(b, i) in rimBulbs" :key="`rb${i}`">
        <circle :cx="b[0]" :cy="b[1]" r="2.6" :fill="i % 2 ? '#fff4d6' : '#ffc46b'" />
      </g>
      <!-- segments -->
      <path v-for="(s, i) in wheel" :key="`sg${i}`" :d="s.d" :fill="s.fill" />
      <circle cx="400" cy="330" r="236" :fill="u('segShade')" />
      <g :stroke="BRASS_HI" stroke-width="1.4" stroke-opacity="0.9">
        <line v-for="(s, i) in wheel" :key="`ln${i}`" :x1="s.line[0]" :y1="s.line[1]" :x2="s.line[2]" :y2="s.line[3]" />
      </g>
      <g v-for="(s, i) in wheel" :key="`tx${i}`" :transform="`translate(${s.tx} ${s.ty}) rotate(${s.rot})`">
        <text
          v-if="s.label"
          y="7"
          text-anchor="middle"
          :font-size="s.label.length > 1 ? 17 : 21"
          font-weight="800"
          :fill="s.dark ? '#1a1207' : '#fff8ec'"
          style="font-family: var(--font-display)"
        >
          {{ s.label }}
        </text>
        <polygon v-else points="0,-9 6,0 0,9 -6,0" fill="#fff4d6" />
      </g>
      <circle
        v-for="(s, i) in wheel"
        :key="`pg${i}`"
        :cx="s.peg[0]"
        :cy="s.peg[1]"
        r="3.4"
        :fill="BRASS_HI"
        stroke="#3a2a10"
        stroke-width="0.8"
      />
      <!-- hub -->
      <circle cx="400" cy="330" r="96" :fill="u('brassV')" />
      <circle cx="400" cy="330" r="90" :fill="u('hub')" />
      <g :stroke="BRASS" stroke-width="1.6" stroke-linecap="round">
        <line v-for="(r, i) in hubRays" :key="`hr${i}`" :x1="r.x1" :y1="r.y1" :x2="r.x2" :y2="r.y2" :opacity="r.long ? 0.9 : 0.45" />
      </g>
      <circle cx="400" cy="330" r="27" :fill="u('brassV')" />
      <text
        x="400"
        y="341"
        text-anchor="middle"
        font-size="30"
        font-style="italic"
        font-weight="700"
        fill="#2a1d08"
        style="font-family: var(--font-display)"
      >
        L
      </text>
      <!-- flapper -->
      <path d="M 384 60 L 416 60 L 400 104 Z" fill="#3a2a10" transform="translate(2 3)" opacity="0.6" />
      <path d="M 384 60 L 416 60 L 400 104 Z" :fill="u('brassV')" stroke="#3a2a10" stroke-width="1" />
      <circle cx="400" cy="62" r="6" fill="#1a1207" :stroke="BRASS_HI" stroke-width="1.5" />
      <rect width="800" height="500" :fill="u('vignette')" opacity="0.8" />
    </g>
  </svg>
</template>
