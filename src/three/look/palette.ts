/**
 * The single source of scene colour ("the Legacy club, after hours").
 * Values are sRGB hex; `color()` returns a linear THREE.Color.
 * UI themes do not relight the rooms. Saturated colour is reserved for
 * outcomes and bet spots.
 */
import { Color } from 'three'

export const palette = {
  // Materials
  lacquer: 0x050506,
  lacquerWarm: 0x0b0806,
  brass: 0xd7a85a,
  brassPale: 0xe8c98d,
  brassDark: 0x8a6430,
  chrome: 0xf2f2f2,
  felt: 0x0d4a3a,
  feltBlue: 0x123a5c,
  feltWine: 0x4a1220,
  leather: 0x3a0d10,
  ivory: 0xf2ead8,
  smoke: 0x1a1c20,
  floor: 0x070708,
  wall: 0x0c0b0b,

  // Light
  keyWarm: 0xffd9a8, // ~3000 K softbox
  keyNeutral: 0xfff1df,
  rimCool: 0xa8c4ff,
  fillDeep: 0x283244,
  bulb: 0xffc477, // incandescent marquee bulb
  ledWhite: 0xfff4e6,

  // Outcomes and bet spots only
  win: 0x2fe39a,
  gold: 0xffc14d,
  lose: 0xff4d5e,
  info: 0x5aa8ff,
  ruby: 0xe0193f,
  sapphire: 0x2563ff,
  emerald: 0x10c27a,
  amethyst: 0x9b4dff,

  // The studio (Crazy Time room) may be loud
  studioMagenta: 0xff2a8a,
  studioCyan: 0x19d3ff,
  studioAmber: 0xffa424,
  studioViolet: 0x7a3cff,
} as const

export type PaletteName = keyof typeof palette

/** Linear-space colour from the palette (or any sRGB hex), optionally scaled for HDR emissives. */
export function color(name: PaletteName | number, intensity = 1): Color {
  const hex = typeof name === 'number' ? name : palette[name]
  return new Color(hex).multiplyScalar(intensity)
}

/** Confetti and celebration colours: brass-led, a few jewel accents. */
export const celebration: readonly number[] = [
  palette.brass,
  palette.brassPale,
  palette.ivory,
  palette.gold,
  palette.ruby,
  palette.emerald,
  palette.sapphire,
]
