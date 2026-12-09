#!/usr/bin/env node
/** Size budgets for the production build in dist/. Run after `npm run build`. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const KB = 1000
const BUDGETS = {
  /** Scripts the first page needs before anything renders, gzipped. */
  entryJs: 130 * KB,
  /** Any single lazy chunk, gzipped. */
  chunkJs: 280 * KB,
  /** Everything copied from public/. */
  publicAssets: 600 * KB,
}

const gzip = (path) => gzipSync(readFileSync(path)).length
const html = readFileSync('dist/index.html', 'utf8')
const entry = [...html.matchAll(/(?:<script[^>]+src|<link rel="modulepreload"[^>]+href)="\/([^"]+\.js)"/g)].map((m) => m[1])
if (!entry.length) throw new Error('no entry script found in dist/index.html')

const size = (path) =>
  statSync(path).isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : statSync(path).size
const chunks = readdirSync('dist/assets')
  .filter((name) => name.endsWith('.js'))
  .map((name) => ({ name, bytes: gzip(join('dist/assets', name)) }))
  .sort((a, b) => b.bytes - a.bytes)
const publicBytes = readdirSync('public').reduce((sum, name) => sum + size(join('public', name)), 0)

const rows = [
  ['entry JS (gzip)', entry.reduce((sum, file) => sum + gzip(join('dist', file)), 0), BUDGETS.entryJs],
  [`largest chunk (gzip) ${chunks[0].name}`, chunks[0].bytes, BUDGETS.chunkJs],
  ['public assets', publicBytes, BUDGETS.publicAssets],
]
for (const [label, bytes, budget] of rows) {
  console.log(`${bytes > budget ? 'OVER' : 'ok  '} ${(bytes / KB).toFixed(1)} / ${budget / KB} kB  ${label}`)
}
process.exitCode = rows.some(([, bytes, budget]) => bytes > budget) ? 1 : 0
