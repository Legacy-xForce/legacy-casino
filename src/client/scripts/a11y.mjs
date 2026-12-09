#!/usr/bin/env node
/**
 * axe over every route, desktop and phone, against a dev server this script starts.
 * Any WCAG 2.x A or AA violation fails.
 *
 *   node scripts/a11y.mjs
 *
 * Browser: CHROMIUM_PATH, else /usr/bin/chromium, else Playwright's own.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const ROUTES = [
  '/login',
  '/no-such-page',
  '/',
  '/markets',
  '/markets/m2',
  '/leaderboard',
  '/activity',
  '/games/blackjack',
  '/games/poker',
  '/games/crazy-time',
  '/games/roulette',
  '/games/slots',
]
const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
}

// No Legacy account here: the checks run with sign-in off.
process.env.VITE_AUTH_DISABLED = 'true'
const server = await createServer({ server: { port: 5189, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const executablePath = process.env.CHROMIUM_PATH ?? (!process.env.CI && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

let failures = 0
try {
  for (const route of ROUTES) {
    for (const [name, options] of Object.entries(VIEWPORTS)) {
      const context = await browser.newContext({ ...options, reducedMotion: 'reduce' })
      const page = await context.newPage()
      try {
        await page.goto(`${base}${route}?tier=low`, { waitUntil: 'load' })
        await page.waitForSelector('h1', { state: 'attached', timeout: 60_000 }).catch(() => {})
        await page.waitForTimeout(2500)
        await page.addScriptTag({ content: axeSource })
        const { violations } = await page.evaluate(() =>
          window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }),
        )
        console.log(`${violations.length ? 'FAIL' : 'ok  '} ${route} ${name}`)
        for (const v of violations) {
          failures += 1
          console.log(`       ${v.id} (${v.impact}): ${v.help}`)
          for (const node of v.nodes.slice(0, 4)) console.log(`         ${node.target.join(' ')}  ${node.html.slice(0, 120)}`)
        }
      } finally {
        await context.close()
      }
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(failures ? `\n${failures} violation(s)` : '\naxe clean')
process.exitCode = failures ? 1 : 0
