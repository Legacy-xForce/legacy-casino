// Writes src/tokens.css from src/shared/tokens.json, the single source of interface colour.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (file) => fileURLToPath(new URL(file, import.meta.url))

export function render(tokens) {
  const block = (selector, entries) => `${selector} {\n${entries.map(([name, value]) => `  ${name}: ${value};`).join('\n')}\n}\n`
  const themes = Object.entries(tokens.themes).map(([name, values], index) => {
    const entries = Object.entries(values).map(([key, value]) => [key === 'color-scheme' ? key : `--c-${key}`, value])
    const selector = `${index === 0 ? ':root,\n' : ''}[data-theme='${name}']`
    return `/* contrast:theme ${name} */\n${block(selector, entries)}`
  })
  return [
    '/* Generated from shared/tokens.json by `npm run tokens`. Do not edit. */\n',
    ...themes,
    block(':root,\n[data-theme]', Object.entries(tokens.gradients)),
    block(':root', Object.entries(tokens.shared)),
    block('.neon-dress', Object.entries(tokens.neonDress)),
  ].join('\n')
}

if (process.argv[1] === path('./tokens.mjs')) {
  writeFileSync(path('../src/tokens.css'), render(JSON.parse(readFileSync(path('../src/shared/tokens.json'), 'utf8'))))
}
