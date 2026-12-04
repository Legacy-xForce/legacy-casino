import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * WCAG AA checks for the generated theme tokens (tokens.css). Each theme block is marked with
 * a `/* contrast:theme <name> *\/` comment. Translucent colours are composited over
 * the background they sit on before measuring.
 */
const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8')

type Rgba = [number, number, number, number]

function parseHex(value: string): Rgba {
  const hex = value.trim().replace('#', '')
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex
  const n = (i: number) => parseInt(full.slice(i, i + 2), 16)
  return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1]
}

function parseColor(value: string): Rgba {
  const v = value.trim()
  if (v.startsWith('#')) return parseHex(v)
  const m = v.match(/rgba?\(([^)]+)\)/)
  if (!m) throw new Error(`Unsupported colour: ${v}`)
  const parts = m[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number)
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1]
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i]! * a + bottom[i]! * (1 - a)).concat(1) as Rgba
}

function luminance([r, g, b]: Rgba) {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrast(fg: Rgba, bg: Rgba) {
  const solidBg = bg[3] < 1 ? over(bg, [0, 0, 0, 1]) : bg
  const solidFg = fg[3] < 1 ? over(fg, solidBg) : fg
  const a = luminance(solidFg)
  const b = luminance(solidBg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function themes() {
  const out: Record<string, Record<string, string>> = {}
  const re = /\/\* contrast:theme (\w+) \*\/[^{]*\{([^}]*)\}/g
  for (const match of css.matchAll(re)) {
    const tokens: Record<string, string> = {}
    for (const decl of match[2]!.matchAll(/--c-([\w-]+):\s*([^;]+);/g)) tokens[decl[1]!] = decl[2]!
    out[match[1]!] = tokens
  }
  return out
}

const all = themes()
const WHITE: Rgba = [255, 255, 255, 1]

describe('theme contrast (WCAG AA)', () => {
  it('finds the three themes', () => {
    expect(Object.keys(all).sort()).toEqual(['midnight', 'synthwave', 'vaporwave'])
  })

  for (const [name, t] of Object.entries(all)) {
    const c = (token: string) => {
      const value = t[token]
      if (!value) throw new Error(`${name}: missing --c-${token}`)
      return parseColor(value)
    }

    describe(name, () => {
      const surfaces = ['base', 'surface', 'surface-2', 'surface-3']
      const text = ['ink', 'muted', 'accent', 'win', 'gold', 'lose', 'info']
      for (const fg of text) {
        for (const bg of surfaces) {
          it(`${fg} on ${bg} >= 4.5`, () => {
            expect(contrast(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5)
          })
        }
      }

      const pairs: [string, string][] = [
        ['on-accent', 'accent'],
        ['on-accent', 'accent-hi'],
        ['on-win', 'win'],
        ['on-danger', 'danger'],
        ['on-danger', 'danger-hi'],
        ['ink', 'felt'],
        ['ink', 'felt-hi'],
        ['ink', 'danger'],
      ]
      for (const [fg, bg] of pairs) {
        it(`${fg} on ${bg} >= 4.5`, () => {
          expect(contrast(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5)
        })
      }

      it('focus ring is visible on every surface (>= 3)', () => {
        for (const bg of surfaces) expect(contrast(c('focus'), c(bg))).toBeGreaterThanOrEqual(3)
      })

      // HUD plates sit over a 3D render. Measure over pure white, the worst case.
      for (const fg of ['overlay-ink', 'muted', 'accent', 'win', 'gold']) {
        it(`${fg} on HUD plate over a white stage >= 4.5`, () => {
          const plate = over(c('overlay'), WHITE)
          expect(contrast(c(fg), plate)).toBeGreaterThanOrEqual(4.5)
        })
      }
    })
  }
})
