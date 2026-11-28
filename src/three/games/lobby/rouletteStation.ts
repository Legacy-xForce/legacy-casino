/** A compact roulette wheel for the lobby hall — same face as the game room. */
import { CircleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three'
import type { DisposeBag } from '@/three/core'
import { materials, palette } from '@/three/look'
import { rouletteFace } from '@/three/games/roulette/face'
import { addRouletteDetail } from '@/three/games/roulette/detail'

const HUB_Y = 0.62

/** Static furniture; the live wheel lives in its own room. */
export function buildRouletteStation(bag: DisposeBag): Group {
  const group = new Group()
  const lacquer = bag.track(materials.lacquer({ clearcoatRoughness: 0.08, smudge: 0 }))
  const brass = bag.track(materials.polishedBrass({ roughness: 0.22 }))
  brass.envMapIntensity = 1.4

  const base = new Mesh(bag.track(new CylinderGeometry(1.02, 1.12, 0.42, 48)), lacquer)
  base.position.y = 0.21
  base.castShadow = true
  group.add(base)

  const rotor = new Group()
  rotor.position.y = HUB_Y
  group.add(rotor)
  const disc = new Mesh(
    bag.track(new CircleGeometry(0.94, 96).rotateX(-Math.PI / 2)),
    bag.track(new MeshStandardMaterial({ map: rouletteFace(), roughness: 0.34, metalness: 0.12, envMapIntensity: 0.6 })),
  )
  rotor.add(disc)
  addRouletteDetail(bag, rotor, 0.94)

  const rim = new Mesh(bag.track(new TorusGeometry(1.0, 0.06, 10, 72).rotateX(Math.PI / 2)), brass)
  rim.position.y = HUB_Y
  group.add(rim)

  const ball = new Mesh(bag.track(new SphereGeometry(0.045, 12, 8)), bag.track(new MeshStandardMaterial({ color: palette.ivory, roughness: 0.22 })))
  ball.position.set(0, HUB_Y + 0.06, -0.96)
  group.add(ball)

  return group
}
