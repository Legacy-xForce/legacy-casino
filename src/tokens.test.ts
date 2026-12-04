import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain script without types
import { render } from '../scripts/tokens.mjs'
import tokens from './shared/tokens.json'

const root = fileURLToPath(new URL('.', import.meta.url))

/** Components that are drawings: their colours belong to the picture. */
const ARTWORK = [
  /^components\/art\//,
  /^components\/lobby\/art\//,
  /^components\/fallback\//,
  /CasinoChip\.vue$/,
  /SunMark\.vue$/,
  /lobby\/Room\w+\.vue$/,
]

describe('colour tokens', () => {
  it('tokens.css is up to date (run `npm run tokens`)', () => {
    expect(readFileSync(`${root}tokens.css`, 'utf8')).toBe(render(tokens))
  })

  it('no component outside the artwork writes a hex colour', () => {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.vue') && !ARTWORK.some((pattern) => pattern.test(file)),
    )
    expect(files.length).toBeGreaterThan(10)
    const offenders = files.filter((file) => /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i.test(readFileSync(root + file, 'utf8')))
    expect(offenders).toEqual([])
  })
})
