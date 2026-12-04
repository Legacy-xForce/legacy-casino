/** A compact roulette wheel for the lobby hall — same face as the game room. */
import { CircleGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three'
import { SEGMENT_DEG } from '@/shared/roulette/config'
import type { DisposeBag } from '@/three/core'
import { materials, palette } from '@/three/look'
import { rouletteFace } from '@/three/games/roulette/face'
import { addRouletteDetail } from '@/three/games/roulette/detail'

/** Height of the rotor, and its size against the full wheel in the game room. */
const HUB_Y = 0.6
export const ROULETTE_RIM = 0.9
export const ROULETTE_BASE = 0.98

/** Static furniture; the live wheel lives in its own room. */
export function buildRouletteStation(bag: DisposeBag): Group {
  const group = new Group()
  const lacquer = bag.track(materials.lacquer({ clearcoatRoughness: 0.08, smudge: 0 }))
  const chrome = bag.track(materials.chrome({ roughness: 0.14 }))
  chrome.envMapIntensity = 1.3

  const base = new Mesh(bag.track(new CylinderGeometry(0.9, ROULETTE_BASE, HUB_Y - 0.05, 48)), lacquer)
  base.position.y = (HUB_Y - 0.05) / 2
  base.castShadow = true
  group.add(base)

  const rotor = new Group()
  rotor.name = 'tabletop'
  rotor.position.y = HUB_Y
  // The resting ball sits in the middle of a pocket (the 0), not on a divider.
  rotor.rotation.y = MathUtils.degToRad(SEGMENT_DEG / 2)
  group.add(rotor)
  const disc = new Mesh(
    bag.track(new CircleGeometry(ROULETTE_RIM - 0.05, 96).rotateX(-Math.PI / 2)),
    bag.track(new MeshStandardMaterial({ map: bag.track(rouletteFace()), roughness: 0.34, metalness: 0.12, envMapIntensity: 0.6 })),
  )
  rotor.add(disc)
  addRouletteDetail(bag, rotor, ROULETTE_RIM - 0.05)

  const rim = new Mesh(bag.track(new TorusGeometry(ROULETTE_RIM, 0.055, 10, 72).rotateX(Math.PI / 2)), chrome)
  rim.position.y = HUB_Y
  group.add(rim)

  const ball = new Mesh(
    bag.track(new SphereGeometry(0.045, 12, 8)),
    bag.track(new MeshStandardMaterial({ color: palette.ivory, roughness: 0.22 })),
  )
  ball.position.set(0, HUB_Y + 0.06, -(ROULETTE_RIM - 0.04))
  ball.name = 'tabletop'
  group.add(ball)

  return group
}
