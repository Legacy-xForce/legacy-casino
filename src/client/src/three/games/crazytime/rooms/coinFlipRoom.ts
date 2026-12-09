/**
 * The Coin Flip bonus room: a heavy two-faced coin on a lacquer cradle between
 * a red and a blue value plaque. Presents only; values and winner come in from
 * the round. Everything that moves is a function of `state`, so timelines can
 * seek into it.
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  TorusGeometry,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { CoinColor } from '@/shared/crazytime/events'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, css, fan, paintOnce, SANS_FONT } from '@/three/kit/canvas'
import { coinPose } from './coinFlipMotion'
import type { BonusRoom } from './types'

const R = 0.62
const THICK = 0.15
/** Height of the coin's centre at rest. */
export const COIN_Y = 2.05

const SIDE = { red: palette.ruby, blue: palette.sapphire } as const
const SIDES = ['red', 'blue'] as const

interface CoinRoomState {
  /** Plaques turned to face the room, 0..1. */
  reveal: number
  flight: number
  settle: number
  /** The winner lights up, 0..1. */
  win: number
}

function paintFace(side: CoinColor, label: string) {
  return paintOnce(`ct-coin:${side}:${label}`, 512, 512, (g, w) => {
    const c = w / 2
    const fill = g.createRadialGradient(c * 0.75, c * 0.65, c * 0.1, c, c, c)
    fill.addColorStop(0, css(SIDE[side]))
    fill.addColorStop(1, side === 'red' ? '#4a0414' : '#06124a')
    g.fillStyle = fill
    g.fillRect(0, 0, w, w)
    g.strokeStyle = css(palette.brassPale)
    g.lineWidth = 14
    g.beginPath()
    g.arc(c, c, c - 34, 0, Math.PI * 2)
    g.stroke()
    fan(g, c, c * 0.62, c * 0.3, css(palette.brassPale, 0.85))
    g.fillStyle = css(palette.ivory)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${label.length > 3 ? 130 : 180}px ${SANS_FONT}`
    g.fillText(label, c, c * 1.15)
    g.font = `700 46px ${SANS_FONT}`
    g.fillText(side.toUpperCase(), c, c * 1.62)
  })
}

function paintPlaque(side: CoinColor, label: string) {
  return paintOnce(`ct-plaque:${side}:${label}`, 384, 448, (g, w, h) => {
    const fill = g.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0, side === 'red' ? '#5a0a1e' : '#0a1a5a')
    fill.addColorStop(1, '#0a0414')
    g.fillStyle = fill
    g.fillRect(0, 0, w, h)
    g.strokeStyle = css(SIDE[side])
    g.lineWidth = 16
    g.strokeRect(18, 18, w - 36, h - 36)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = css(palette.ivory)
    g.font = `700 56px ${SANS_FONT}`
    g.fillText(side.toUpperCase(), w / 2, 86)
    g.font = `700 ${label.length > 3 ? 116 : 160}px ${SANS_FONT}`
    g.fillText(label, w / 2, h / 2 + 10)
    g.font = `600 40px ${SANS_FONT}`
    g.fillText('PAYS', w / 2, h - 84)
  })
}

export function buildCoinFlipRoom(bag: DisposeBag, options: { envMap: Texture }): BonusRoom {
  const group = new Group()
  group.name = 'coin-flip-room'

  const brass = bag.track(materials.polishedBrass({ roughness: 0.2 }))
  brass.envMap = options.envMap
  brass.envMapIntensity = 1.5
  const lacquer = bag.track(materials.lacquer())

  /** A lit printed surface whose picture can be swapped. */
  function printed(initial: HTMLCanvasElement) {
    const map = bag.track(canvasTexture(initial))
    const material = bag.track(materials.lacquer({ color: 0xffffff }))
    material.roughnessMap = null
    material.map = map
    material.emissiveMap = map
    material.emissive = color(0xffffff)
    material.emissiveIntensity = 0.45
    return {
      material,
      paint(canvas: HTMLCanvasElement) {
        if (map.image === canvas) return
        map.image = canvas
        map.needsUpdate = true
      },
    }
  }

  // The coin: brass body with a reeded edge, an enamel face each way.
  const coin = new Group()
  coin.position.y = COIN_Y
  const body = new Mesh(bag.track(new CylinderGeometry(R, R, THICK, 72, 1, true)), brass)
  body.rotation.x = Math.PI / 2
  coin.add(body)
  const reeds = new InstancedMesh(bag.track(new BoxGeometry(0.018, 0.03, THICK * 0.86)), brass, 96)
  const m = new Matrix4()
  for (let i = 0; i < reeds.count; i += 1) {
    const a = (i / reeds.count) * Math.PI * 2
    m.makeRotationZ(a - Math.PI / 2).setPosition(Math.cos(a) * R, Math.sin(a) * R, 0)
    reeds.setMatrixAt(i, m)
  }
  coin.add(reeds)
  const faceGeometry = bag.track(new CircleGeometry(R - 0.02, 72))
  const rimGeometry = bag.track(new TorusGeometry(R - 0.015, 0.032, 16, 72))
  const faces = {} as Record<CoinColor, ReturnType<typeof printed>>
  for (const side of SIDES) {
    faces[side] = printed(paintFace(side, '?'))
    const dir = side === 'red' ? 1 : -1
    const face = new Mesh(faceGeometry, faces[side].material)
    face.position.z = (dir * THICK) / 2
    // The back face is mounted upside down, so it reads upright once the coin has turned over.
    if (side === 'blue') face.rotation.x = Math.PI
    const rim = new Mesh(rimGeometry, brass)
    rim.position.z = (dir * THICK) / 2
    coin.add(face, rim)
  }
  group.add(coin)

  // The cradle: stacked lacquer drums with a brass lip and a ring of light.
  const top = COIN_Y - R - 0.05
  const drum = (radiusTop: number, radiusBottom: number, y: number, height: number) => {
    const mesh = new Mesh(bag.track(new CylinderGeometry(radiusTop, radiusBottom, height, 64)), lacquer)
    mesh.position.y = y
    group.add(mesh)
  }
  drum(0.42, 0.5, top - 0.09, 0.16)
  drum(0.26, 0.34, (top - 0.17) / 2, top - 0.17)
  drum(0.66, 0.72, 0.07, 0.14)
  const ringMaterial = bag.track(materials.led({ color: palette.studioAmber, intensity: 3 }))
  for (const [radius, y] of [
    [0.43, top - 0.01],
    [0.69, 0.15],
  ] as const) {
    const ring = new Mesh(bag.track(new TorusGeometry(radius, 0.016, 12, 72)), ringMaterial)
    ring.rotation.x = Math.PI / 2
    ring.position.y = y
    group.add(ring)
  }

  // Value plaques.
  const slab = bag.track(new RoundedBoxGeometry(0.82, 0.95, 0.09, 3, 0.035))
  const picture = bag.track(new PlaneGeometry(0.74, 0.87))
  const plaques = {} as Record<CoinColor, { group: Group; print: ReturnType<typeof printed> }>
  for (const side of SIDES) {
    const plaque = new Group()
    const print = printed(paintPlaque(side, '?'))
    const front = new Mesh(picture, print.material)
    front.position.z = 0.047
    plaque.add(new Mesh(slab, lacquer), front)
    group.add(plaque)
    plaques[side] = { group: plaque, print }
  }

  const state: CoinRoomState = { reveal: 1, flight: 0, settle: 0, win: 0 }
  let winner: CoinColor | null = null
  let portrait = false
  const idle = color(palette.studioAmber)
  const winning = { red: color(SIDE.red), blue: color(SIDE.blue) }

  function update() {
    const pose = coinPose(winner ?? 'red', winner ? state.flight : 0, winner ? state.settle : 0)
    coin.position.y = COIN_Y + pose.lift
    coin.rotation.x = pose.turn
    const lit = winner ? state.win : 0
    for (const side of SIDES) {
      const dir = side === 'red' ? -1 : 1
      const won = winner === side
      const plaque = plaques[side]
      plaque.group.position.set(
        dir * (portrait ? 0.56 : 1.4),
        (portrait ? 0.72 : COIN_Y - 0.1) + (won ? lit * 0.08 : 0),
        portrait ? 0.85 : 0,
      )
      plaque.group.rotation.y = -dir * 0.22 + dir * (1 - state.reveal) * Math.PI * 0.5
      plaque.group.scale.setScalar((portrait ? 0.9 : 1) * (1 + (won ? lit * 0.1 : -lit * 0.08)))
      plaque.print.material.emissiveIntensity = 0.45 + (won ? lit * 0.5 : -lit * 0.36)
      faces[side].material.emissiveIntensity = 0.4 + (won ? lit * 0.35 : 0)
    }
    ringMaterial.emissive.copy(idle).lerp(winner ? winning[winner] : idle, lit)
    ringMaterial.emissiveIntensity = 3 + lit * 2.5
  }
  update()

  /** Null values show question marks; a null winner leaves the coin untossed. */
  function set(values: Record<CoinColor, number> | null, next: CoinColor | null) {
    winner = next
    for (const side of SIDES) {
      const label = values ? `${values[side]}×` : '?'
      faces[side].paint(paintFace(side, label))
      plaques[side].print.paint(paintPlaque(side, label))
    }
  }

  return {
    group,
    enter() {
      set(null, null)
      Object.assign(state, { reveal: 0, flight: 0, settle: 0, win: 0 })
    },
    play(tl, event) {
      if (event.type !== 'coin-flip') return
      set(event, event.winner)
      tl.fromTo(state, { reveal: 0, flight: 0, settle: 0, win: 0 }, { reveal: 1, duration: 0.7, ease: 'back.out(1.4)' }, 0.1)
      tl.fromTo(state, { flight: 0 }, { flight: 1, duration: 1.6, ease: 'none', immediateRender: false }, 1.2)
      tl.fromTo(state, { settle: 0 }, { settle: 1, duration: 0.8, ease: 'none', immediateRender: false }, 2.8)
      tl.fromTo(state, { win: 0 }, { win: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, 2.85)
      tl.to({}, { duration: 0.01 }, 4.2)
    },
    sync(snapshot) {
      const outcome = snapshot.bonus?.kind === 'COIN_FLIP' ? snapshot.bonus : null
      set(outcome, outcome?.winner ?? null)
      Object.assign(state, { reveal: 1, flight: 1, settle: 1, win: outcome ? 1 : 0 })
    },
    setPortrait(next) {
      portrait = next
    },
    bounds: (narrow) => (narrow ? { width: 2.2, bottom: 0.15, top: 3.6 } : { width: 4.1, bottom: 0.55, top: 3.6 }),
    update,
  }
}
