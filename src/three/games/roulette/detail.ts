/**
 * Raised hardware for a roulette rotor: brass dividers between the pockets,
 * a hub ring and a lacquered centre. One InstancedMesh for all 38 dividers,
 * so the detail costs two draw calls instead of forty.
 */
import {
  BoxGeometry,
  CircleGeometry,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  TorusGeometry,
  type Group,
} from 'three'
import type { DisposeBag } from '@/three/core'
import { materials } from '@/three/look'
import { SEGMENT_COUNT, SEGMENT_DEG } from '@/shared/roulette/config'
import { rouletteHub } from './face'

/** Adds the hardware to a rotor whose face disc is at local y = 0. */
export function addRouletteDetail(bag: DisposeBag, rotor: Group, radius: number): void {
  const inner = radius * 0.29
  const outer = radius * 0.985
  const middle = (inner + outer) / 2

  const brass = bag.track(materials.polishedBrass({ roughness: 0.13 }))
  brass.envMapIntensity = 1.7

  const dividerGeometry = bag.track(new BoxGeometry(0.014, 0.026, outer - inner))
  const dividers = new InstancedMesh(dividerGeometry, brass, SEGMENT_COUNT)
  const dummy = new Object3D()
  for (let i = 0; i < SEGMENT_COUNT; i += 1) {
    const angle = MathUtils.degToRad(i * SEGMENT_DEG)
    dummy.position.set(Math.sin(angle) * middle, 0.014, -Math.cos(angle) * middle)
    dummy.rotation.set(0, -angle, 0)
    dummy.updateMatrix()
    dividers.setMatrixAt(i, dummy.matrix)
  }
  dividers.instanceMatrix.needsUpdate = true
  rotor.add(dividers)

  const hub = new Mesh(
    bag.track(new CircleGeometry(inner, 96).rotateX(-Math.PI / 2)),
    bag.track(
      new MeshPhysicalMaterial({
        map: rouletteHub(),
        roughness: 0.18,
        metalness: 0.32,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.4,
      }),
    ),
  )
  hub.position.y = 0.018
  rotor.add(hub)

  const ring = new Mesh(bag.track(new TorusGeometry(inner, 0.022, 10, 96).rotateX(Math.PI / 2)), brass)
  ring.position.y = 0.024
  rotor.add(ring)

  const innerRing = new Mesh(bag.track(new TorusGeometry(inner + 0.035, 0.009, 8, 96).rotateX(Math.PI / 2)), brass)
  innerRing.position.y = 0.02
  rotor.add(innerRing)
}
