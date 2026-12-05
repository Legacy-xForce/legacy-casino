#!/usr/bin/env node
/**
 * Browser validation of every 3D scene, against a dev server this script starts.
 *
 *   node scripts/validate.mjs [--shots <dir>] [--switches 20]
 *
 * For each scene and quality tier: it loads, logs no error and stays inside the
 * triangle and draw-call budgets (src/three/README.md). The Crazy Time bonus rooms
 * are checked the same way, with a round forced onto each. Then it walks the games
 * `--switches` times in one page and checks that GPU resources do not pile up.
 * `--software` renders on SwiftShader, as CI does.
 * Browser: CHROMIUM_PATH, else /usr/bin/chromium, else Playwright's own
 * (`npx playwright-core install --with-deps chromium`). Works without a GPU.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const argv = process.argv.slice(2)
const option = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback)
const shots = option('shots', null)
const switches = Number(option('switches', 20))

const ROUTES = ['/lab', '/', '/games/blackjack', '/games/poker', '/games/crazy-time', '/games/roulette', '/games/slots']
const BUDGETS = {
  high: { triangles: 800_000, drawCalls: 200 },
  medium: { triangles: 450_000, drawCalls: 150 },
  low: { triangles: 250_000, drawCalls: 100 },
}
const READY_MS = 120_000
/** Crazy Time bonuses that have their own 3D room. */
const BONUS_ROOMS = ['COIN_FLIP', 'CASH_HUNT', 'PACHINKO', 'CRAZY_TIME']

const failures = []
const fail = (message) => {
  failures.push(message)
  console.log(`FAIL ${message}`)
}

// No Legacy account here: the checks run with sign-in off.
process.env.VITE_AUTH_DISABLED = 'true'
const server = await createServer({ server: { port: 5188, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')

const executablePath = process.env.CHROMIUM_PATH ?? (!process.env.CI && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const software = argv.includes('--software')
const gpu = software ? ['--use-angle=swiftshader'] : ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu']
const browser = await chromium.launch({ executablePath, args: [...gpu, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })

// Software frames are slow. Half resolution on the same layout draws a quarter of the
// pixels and submits the same scene to the GPU.
const CONTEXT = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: software ? 0.5 : 1 }

async function openPage() {
  const browserContext = await browser.newContext(CONTEXT)
  const page = await browserContext.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  return { context: browserContext, page, errors }
}

/**
 * Screenshots are for people to look at. A runner too slow to deliver one is
 * reported and does not fail the checks.
 */
async function shoot(page, name) {
  if (!shots) return
  try {
    await page.screenshot({ path: `${shots}/${name}.png`, timeout: 90_000 })
  } catch (error) {
    console.log(`warn no screenshot ${name}: ${error.message.split('\n')[0]}`)
  }
}

/** Waits for the scene and a few frames, then reads the stage counters. */
async function stats(page) {
  await page.waitForFunction(() => window.__stage?.stats.triangles > 0, null, { timeout: READY_MS })
  await page.waitForTimeout(1500)
  // The counters describe the last rendered frame, and a software frame can take
  // longer than that wait: make sure two more have been drawn.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  return page.evaluate(() => ({ ...window.__stage.stats }))
}

/** Starts a round that lands on `spot` and fast-forwards to its bonus reveal. */
async function enterBonus(page, spot) {
  await page.waitForFunction(() => window.__crazy && window.__crazy.game.phase === 'betting', null, { timeout: READY_MS })
  await page.evaluate(async (target) => {
    const [{ WHEEL_ORDER }, { createRoundPayload }, { createSeededRng }] = await Promise.all(
      ['crazytime/config', 'crazytime/resolve', 'rng'].map((name) => import(`/src/shared/${name}.ts`)),
    )
    const rng = createSeededRng(`validate-${target}`)
    let first = true
    const forced = { next: rng.next, int: (max) => (first ? ((first = false), WHEEL_ORDER.indexOf(target)) : rng.int(max)) }
    void window.__crazy.game.startRound(createRoundPayload(forced, { roundId: `v-${target}`, startedAt: Date.now(), durationMs: 2000 }))
  }, spot)
  // Skip the wheel spin and the intro: animation time stretches when frames are
  // slow, and what is measured is the room during its reveal.
  await page.waitForFunction(
    () => {
      const { game } = window.__crazy
      if (game.phase === 'bonus-reveal') return true
      if (game.phase !== 'betting') game.skip()
      return false
    },
    null,
    { timeout: READY_MS, polling: 1000 },
  )
}

if (shots) mkdirSync(shots, { recursive: true })

try {
  for (const route of ROUTES) {
    for (const [tier, budget] of Object.entries(BUDGETS)) {
      const label = `${route} ${tier}`
      const { context, page, errors } = await openPage()
      try {
        await page.goto(`${base}${route}?tier=${tier}${route === '/lab' ? '&t=4' : ''}`)
        const seen = await stats(page)
        console.log(`     ${label.padEnd(28)} ${seen.drawCalls} calls, ${Math.round(seen.triangles / 1000)}k triangles`)
        for (const key of ['triangles', 'drawCalls']) {
          if (seen[key] > budget[key]) fail(`${label}: ${seen[key]} ${key}, budget ${budget[key]}`)
        }
        await shoot(page, `${route.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'lobby'}-${tier}`)
      } catch (error) {
        fail(`${label}: ${error.message.split('\n')[0]}`)
      }
      for (const message of errors) fail(`${label}: ${message.slice(0, 300)}`)
      await context.close()
    }
  }

  for (const spot of BONUS_ROOMS) {
    for (const [tier, budget] of Object.entries(BUDGETS)) {
      const label = `bonus ${spot} ${tier}`
      const { context, page, errors } = await openPage()
      try {
        await page.goto(`${base}/games/crazy-time?tier=${tier}`)
        await stats(page)
        await enterBonus(page, spot)
        const seen = await stats(page)
        console.log(`     ${label.padEnd(28)} ${seen.drawCalls} calls, ${Math.round(seen.triangles / 1000)}k triangles`)
        for (const key of ['triangles', 'drawCalls']) {
          if (seen[key] > budget[key]) fail(`${label}: ${seen[key]} ${key}, budget ${budget[key]}`)
        }
        await shoot(page, `bonus-${spot.toLowerCase()}-${tier}`)
      } catch (error) {
        fail(`${label}: ${error.message.split('\n')[0]}`)
      }
      for (const message of errors) fail(`${label}: ${message.slice(0, 300)}`)
      await context.close()
    }
  }

  // Leak test: one page, route to route through the app's own router.
  const { context, page, errors } = await openPage()
  const games = ROUTES.filter((route) => route !== '/lab')
  await page.goto(`${base}${games[0]}?tier=low`)
  await stats(page)
  const history = new Map()
  for (let i = 1; i <= switches; i += 1) {
    const route = games[i % games.length]
    await page.evaluate((to) => {
      delete window.__stage
      window.history.pushState({}, '', `${to}?tier=low`)
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    }, route)
    const seen = await stats(page)
    const canvases = await page.locator('canvas').count()
    history.set(route, [...(history.get(route) ?? []), { ...seen, canvases }])
    console.log(
      `     switch ${String(i).padStart(2)} ${route.padEnd(18)} ${seen.geometries} geometries, ${seen.textures} textures, ${seen.programs} programs, ${canvases} canvases`,
    )
  }
  for (const [route, visits] of history) {
    if (visits.length < 2) continue
    const [first, last] = [visits[0], visits.at(-1)]
    for (const key of ['geometries', 'textures', 'canvases']) {
      // A little slack for resources created on first use after the sample.
      if (last[key] > first[key] + Math.max(2, first[key] * 0.05)) fail(`leak on ${route}: ${key} ${first[key]} -> ${last[key]}`)
    }
  }
  for (const message of errors) fail(`route switching: ${message.slice(0, 300)}`)
  await context.close()
} finally {
  await browser.close()
  await server.close()
}

console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall scenes within budget, no leak')
process.exitCode = failures.length ? 1 : 0
