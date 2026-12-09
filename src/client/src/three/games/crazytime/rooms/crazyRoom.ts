/**
 * The Crazy Time bonus room: doors part on a second 54-segment wheel read by
 * three coloured flappers. Picks and the three readings are DOM controls under
 * the wheel; this draws the wheel the round decided.
 */
import { BoxGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Texture } from 'three'
import { CRAZY_WHEEL_ORDER, FLAPPER_COLORS, FLAPPER_OFFSETS, type CrazySegment, type FlapperColor } from '@/shared/crazytime/config'
import { SEGMENT_DEG, segmentAtFlapper, wheelAngle, type WheelSpin } from '@/shared/crazytime/wheel'
import type { DisposeBag } from '@/three/core'
import { materials, palette } from '@/three/look'
import { canvasTexture, css, fan, paintOnce, SANS_FONT } from '@/three/kit/canvas'
import { buildHeroWheel, FRAME_R, HUB_Y, type HeroSegment } from '../heroWheel'
import type { BonusRoom } from './types'

const FLAPPER_HEX: Record<FlapperColor, number> = { green: 0x22c55e, blue: 0x3b82f6, yellow: 0xfacc15 }

function segmentHex(value: CrazySegment) {
  if (typeof value !== 'number') return palette.lose
  if (value >= 100) return palette.gold
  if (value >= 50) return palette.studioMagenta
  if (value >= 25) return palette.amethyst
  if (value >= 15) return palette.sapphire
  return 0x7d8aab
}

const SEGMENTS: HeroSegment[] = CRAZY_WHEEL_ORDER.map((value) => ({
  color: css(segmentHex(value)),
  label: value === 'DOUBLE' ? '×2' : value === 'TRIPLE' ? '×3' : String(value),
  // Written along the radius: this wheel is all two and three digit numbers.
  kind: 'bonus',
  size: 92,
}))

/** One painted marquee, cut down the middle into the two doors. */
function paintDoors() {
  return paintOnce('ct-crazy-doors', 1024, 1024, (g, w, h) => {
    const fill = g.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0, '#3a0620')
    fill.addColorStop(1, '#12031f')
    g.fillStyle = fill
    g.fillRect(0, 0, w, h)
    g.strokeStyle = css(palette.studioAmber)
    g.lineWidth = 14
    g.strokeRect(24, 24, w / 2 - 40, h - 48)
    g.strokeRect(w / 2 + 16, 24, w / 2 - 40, h - 48)
    fan(g, w / 2, h * 0.4, w * 0.24, css(palette.studioAmber))
    g.fillStyle = css(palette.ivory)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 150px ${SANS_FONT}`
    g.fillText('CRAZY', w / 2, h * 0.57)
    g.fillText('TIME', w / 2, h * 0.73)
  })
}

export function buildCrazyRoom(bag: DisposeBag, options: { envMap: Texture }): BonusRoom {
  const group = new Group()
  group.name = 'crazy-time-room'

  const wheel = buildHeroWheel(bag, { segments: SEGMENTS, envMap: options.envMap, detail: 1 })
  group.add(wheel.group)
  wheel.bulbs.chaseHz = 1
  wheel.leds.chaseHz = 1

  // The flappers, standing off the frame and pointing at the hub.
  const cone = bag.track(new ConeGeometry(0.15, 0.42, 4))
  const pointers = {} as Record<FlapperColor, { mesh: Mesh; material: ReturnType<typeof materials.led> }>
  for (const name of FLAPPER_COLORS) {
    const material = bag.track(materials.led({ color: FLAPPER_HEX[name], intensity: 1.6 }))
    const mesh = new Mesh(cone, material)
    const angle = (FLAPPER_OFFSETS[name] * SEGMENT_DEG * Math.PI) / 180
    const radius = FRAME_R + 0.08
    mesh.position.set(Math.sin(angle) * radius, HUB_Y + Math.cos(angle) * radius, 0.24)
    // The cone points up at rest; turn its tip to the centre.
    mesh.rotation.z = Math.PI - angle
    group.add(mesh)
    pointers[name] = { mesh, material }
  }

  // The doors.
  const doorW = FRAME_R + 0.3
  const doorH = FRAME_R * 2 + 0.3
  const lacquer = bag.track(materials.lacquer({ color: 0x1a0410 }))
  const slab = bag.track(new BoxGeometry(doorW, doorH, 0.08))
  const doorMap = bag.track(canvasTexture(paintDoors()))
  const print = bag.track(new MeshBasicMaterial({ map: doorMap, color: 0xd8d8d8 }))
  const doors = ([-1, 1] as const).map((side) => {
    const door = new Group()
    const face = new PlaneGeometry(doorW, doorH)
    const uv = face.getAttribute('uv')
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) / 2 + (side < 0 ? 0 : 0.5))
    const front = new Mesh(bag.track(face), print)
    front.position.z = 0.045
    door.add(new Mesh(slab, lacquer), front)
    door.position.set((side * doorW) / 2, HUB_Y, 0.52)
    group.add(door)
    return { door, side }
  })

  const state = { door: 1, ms: 0, settled: 0 }
  let spin: WheelSpin | null = null
  let rest = 0
  let previous = 0
  /** Flappers that have their final multiplier after this spin. */
  let done: Partial<Record<FlapperColor, boolean>> = {}
  let yours: FlapperColor | null = null
  let jump = true

  function update(dt: number, elapsed: number) {
    const angle = spin ? wheelAngle(spin, state.ms) : rest
    wheel.setAngle(angle)
    if (jump || dt <= 0 || Math.abs(angle - previous) > 40) wheel.settle(angle)
    else wheel.step(dt, angle)
    jump = false
    const speed = dt > 0 ? Math.abs(angle - previous) / dt : 0
    previous = angle
    wheel.setBlur((Math.max(0, speed - 240) * Math.PI) / 180 / 50)
    wheel.setHighlight(segmentAtFlapper(angle, FLAPPER_OFFSETS[yours ?? 'blue']), yours ? state.settled * 0.6 : 0)
    wheel.setGlow(1.7)
    wheel.bulbs.update(elapsed * 0.6)
    wheel.leds.update(elapsed)
    for (const name of FLAPPER_COLORS) {
      const lit = done[name] ? state.settled : 0
      pointers[name].material.emissiveIntensity = 1.6 + lit * 2.6
      pointers[name].mesh.scale.setScalar(1 + lit * 0.25 + (yours === name ? 0.15 : 0))
    }
    for (const { door, side } of doors) {
      door.visible = state.door < 0.999
      door.position.x = side * (doorW / 2 + state.door * doorW * 1.15)
    }
  }

  return {
    group,
    enter(tl, at) {
      spin = null
      rest = 0
      done = {}
      yours = null
      jump = true
      Object.assign(state, { door: 0, ms: 0, settled: 0 })
      tl.fromTo(state, { door: 0 }, { door: 1, duration: 0.75, ease: 'power2.inOut', immediateRender: false }, at + 0.3)
    },
    play(tl, event) {
      if (event.type === 'bonus-pick') {
        state.door = 1
      } else if (event.type === 'crazy-spin') {
        spin = event.spin.spin
        rest = spin.toAngle
        yours = event.yourFlapper
        done = Object.fromEntries(FLAPPER_COLORS.map((name) => [name, event.spin.reads[name].multiplier !== null]))
        const duration = spin.durationMs / 1000
        tl.fromTo(state, { door: 1, ms: 0, settled: 0 }, { ms: spin.durationMs, duration, ease: 'none' }, 0)
        tl.fromTo(state, { settled: 0 }, { settled: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, duration)
        tl.to({}, { duration: 0.01 }, duration + 0.6)
      }
    },
    sync(snapshot) {
      const outcome = snapshot.bonus?.kind === 'CRAZY_TIME' ? snapshot.bonus : null
      const last = outcome?.spins[snapshot.bonusStep - 1]
      spin = null
      rest = last?.spin.toAngle ?? 0
      done = last ? Object.fromEntries(FLAPPER_COLORS.map((name) => [name, last.reads[name].multiplier !== null])) : {}
      const selected = snapshot.pick?.selection
      yours = typeof selected === 'string' ? selected : null
      jump = true
      Object.assign(state, { door: 1, ms: 0, settled: last ? 1 : 0 })
    },
    setPortrait() {},
    // The bottom margin keeps the green and yellow flappers clear of the readings bar.
    bounds: (portrait) => ({ width: (FRAME_R + 0.32) * 2, bottom: portrait ? -1.9 : -0.85, top: HUB_Y + FRAME_R + 0.5 }),
    update,
  }
}
