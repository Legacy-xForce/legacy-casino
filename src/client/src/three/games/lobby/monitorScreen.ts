/** Paints the picture on a lobby monitor. Laid out on a 640 × 360 grid. */
import { css } from '@/three/kit/canvas'
import { palette } from '@/three/look'
import { avatarBox, BOARD, type MonitorId, type ScreenData } from './monitorIds'

export const PICTURE = { width: 1024, height: 576 } as const
/** Rows under the picture holding the solid patch the power light samples. */
export const LED_STRIP = 16

const FONT = '"Jost Variable", sans-serif'
const INK = '#eef0ff'
const MUTED = 'rgba(224,222,255,0.68)'

const TITLES: Record<MonitorId, { title: string; footer: string; tint: number }> = {
  markets: { title: 'PREDICTION MARKETS', footer: 'ALL MARKETS  ›', tint: palette.studioCyan },
  club: { title: 'LEADERBOARD', footer: 'FULL TABLE  ›', tint: palette.studioMagenta },
}

type Ctx = CanvasRenderingContext2D

function spaced(g: Ctx, spacing: number) {
  if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`
}

/** `text` cut with an ellipsis to fit `width`. */
function fit(g: Ctx, text: string, width: number): string {
  if (g.measureText(text).width <= width) return text
  let cut = text
  while (cut && g.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

/** At most two lines; the second is cut if the text runs on. */
function wrap(g: Ctx, text: string, width: number): string[] {
  const words = text.split(' ')
  let first = words.shift() ?? ''
  while (words.length && g.measureText(`${first} ${words[0]}`).width <= width) first += ` ${words.shift()}`
  return words.length ? [fit(g, first, width), fit(g, words.join(' '), width)] : [fit(g, first, width)]
}

function paintMarkets(g: Ctx, rows: ScreenData['markets']) {
  if (!rows.length) {
    g.font = `500 34px ${FONT}`
    g.fillStyle = INK
    g.fillText('No open markets', 30, 180)
    return
  }
  rows.forEach((row, i) => {
    const top = 76 + i * 124
    g.font = `500 33px ${FONT}`
    g.fillStyle = INK
    const lines = wrap(g, row.question, 450)
    lines.forEach((line, k) => g.fillText(line, 28, top + 32 + k * 36))
    g.font = `400 26px ${FONT}`
    g.fillStyle = MUTED
    g.fillText(fit(g, row.label, 220), 28, top + 108)
    g.fillStyle = 'rgba(255,255,255,0.14)'
    g.fillRect(262, top + 97, 216, 7)
    g.fillStyle = row.color
    g.fillRect(262, top + 97, (216 * row.percent) / 100, 7)
    g.font = `600 62px ${FONT}`
    g.fillStyle = INK
    g.textAlign = 'right'
    g.fillText(`${row.percent}%`, 614, top + 74)
    g.textAlign = 'left'
    if (i) {
      g.fillStyle = 'rgba(160,150,255,0.18)'
      g.fillRect(28, top - 4, 584, 1.5)
    }
  })
}

/** Who has no picture, and what shows under one while it loads or in the floor's reflection. */
function paintInitials(g: Ctx, row: ScreenData['board'][number], box: ReturnType<typeof avatarBox>) {
  const radius = box.size / 2
  g.beginPath()
  g.arc(box.x + radius, box.y + radius, radius - 1, 0, Math.PI * 2)
  g.fillStyle = '#1a1240'
  g.fill()
  g.lineWidth = 2
  g.strokeStyle = row.color
  g.stroke()
  g.font = `600 22px ${FONT}`
  g.fillStyle = INK
  g.textAlign = 'center'
  g.fillText(row.name.slice(0, 1).toUpperCase(), box.x + radius, box.y + radius + 8)
  g.textAlign = 'left'
}

function paintBoard(g: Ctx, rows: ScreenData['board'], tint: number) {
  rows.forEach((row, i) => {
    const y = BOARD.baseline + i * BOARD.step
    if (row.you) {
      g.fillStyle = css(palette.studioAmber, 0.16)
      g.fillRect(14, y - 42, 612, 56)
    }
    g.font = `700 36px ${FONT}`
    g.fillStyle = row.you ? css(palette.studioAmber) : css(tint)
    g.fillText(String(row.rank), 28, y)
    paintInitials(g, row, avatarBox(i))
    g.font = `500 40px ${FONT}`
    g.fillStyle = row.you ? css(palette.studioAmber) : INK
    g.fillText(fit(g, row.name, 285), 154, y)
    g.font = `600 40px ${FONT}`
    g.textAlign = 'right'
    g.fillText(row.worth.toLocaleString('en-US'), 612, y)
    g.textAlign = 'left'
  })
}

export function paintMonitor(canvas: HTMLCanvasElement, id: MonitorId, data: ScreenData) {
  const g = canvas.getContext('2d')!
  const { title, footer, tint } = TITLES[id]
  g.setTransform(PICTURE.width / 640, 0, 0, PICTURE.height / 360, 0, 0)

  const wash = g.createLinearGradient(0, 0, 0, 360)
  wash.addColorStop(0, '#1c1445')
  wash.addColorStop(1, '#0b0721')
  g.fillStyle = wash
  g.fillRect(0, 0, 640, 360)

  // Header bar and footer.
  g.fillStyle = css(tint, 0.2)
  g.fillRect(0, 0, 640, 58)
  g.fillStyle = css(tint)
  g.fillRect(0, 58, 640, 3)
  g.textBaseline = 'alphabetic'
  g.textAlign = 'left'
  spaced(g, 4)
  g.font = `700 29px ${FONT}`
  g.fillText(title, 28, 40)
  g.font = `600 21px ${FONT}`
  g.textAlign = 'right'
  g.fillText(footer, 614, 347)
  g.textAlign = 'left'
  spaced(g, 0)

  if (id === 'markets') paintMarkets(g, data.markets)
  else paintBoard(g, data.board, tint)

  // The glass: fine pixel rows and a soft diagonal glare.
  g.fillStyle = 'rgba(0,0,0,0.13)'
  for (let y = 0; y < 360; y += 3) g.fillRect(0, y, 640, 1)
  const glare = g.createLinearGradient(0, 0, 380, 330)
  glare.addColorStop(0, 'rgba(255,255,255,0.09)')
  glare.addColorStop(0.55, 'rgba(255,255,255,0.025)')
  glare.addColorStop(0.56, 'rgba(255,255,255,0)')
  g.fillStyle = glare
  g.fillRect(0, 0, 640, 360)

  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = '#5dffd0'
  g.fillRect(0, PICTURE.height, PICTURE.width, LED_STRIP)
}
