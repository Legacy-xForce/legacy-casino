#!/usr/bin/env node
/**
 * Screenshot a running dev server with GPU-accelerated headless Chromium.
 *
 *   node scripts/shot.mjs --url http://localhost:5173/lab --out /path/shot.png
 *
 * Options: --width 1440 --height 900 --wait 2500 (ms after load / each action)
 *          --mobile            (390x844, touch, DPR 2)
 *          --reduced-motion
 *          --click "css or text=..."   repeatable, run in order
 *          --after 1200        ms to wait after the last click before the shot
 *          --eval "js"         evaluated in the page before the shot, result printed
 *          --frames N --every MS       save N frames as out-0.png, out-1.png, ...
 * Console errors and the WebGL renderer name are printed to stdout.
 */
import { chromium } from 'playwright-core'

const argv = process.argv.slice(2)
const all = (name) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []))
const one = (name, fallback) => all(name)[0] ?? fallback
const has = (name) => argv.includes(`--${name}`)

const url = one('url', 'http://localhost:5173/')
const out = one('out')
if (!out) throw new Error('--out is required')
const mobile = has('mobile')
const wait = Number(one('wait', 2500))

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  args: ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'],
})
try {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: Number(one('width', 1440)), height: Number(one('height', 900)) },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: has('reduced-motion') ? 'reduce' : 'no-preference',
  })
  const page = await context.newPage()
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[console.${m.type()}] ${m.text().slice(0, 400)}`))
  page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`))
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForTimeout(wait)
  const clicks = all('click')
  for (const [i, selector] of clicks.entries()) {
    await page.locator(selector).first().click({ timeout: 5000 })
    await page.waitForTimeout(i === clicks.length - 1 ? Number(one('after', wait)) : wait)
  }
  const script = one('eval')
  if (script) console.log('[eval]', JSON.stringify(await page.evaluate(script)))
  const frames = Number(one('frames', 1))
  for (let i = 0; i < frames; i += 1) {
    const path = frames > 1 ? out.replace(/\.png$/, `-${i}.png`) : out
    await page.screenshot({ path })
    console.log('saved', path)
    if (i < frames - 1) await page.waitForTimeout(Number(one('every', 500)))
  }
  console.log(
    '[webgl]',
    await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      if (!gl) return 'WebGL2 unavailable'
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown renderer'
    }),
  )
} finally {
  await browser.close()
}
