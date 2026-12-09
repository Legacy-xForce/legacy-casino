/** Anchor projection (3D → CSS px) and tap picking via userData.pickId. */
import { Raycaster, Vector2, Vector3, type Camera, type Object3D } from 'three'
import type { Anchor } from './types'

const v = new Vector3()
const ndc = new Vector3()

/** Project a world position to CSS pixels relative to the stage. */
export function projectToScreen(position: Vector3, camera: Camera, width: number, height: number, out: Anchor): Anchor {
  v.copy(position)
  // Behind the camera?
  ndc.copy(v).applyMatrix4(camera.matrixWorldInverse)
  const inFront = ndc.z < 0
  v.project(camera)
  out.x = (v.x * 0.5 + 0.5) * width
  out.y = (-v.y * 0.5 + 0.5) * height
  out.visible = inFront && v.x >= -1.1 && v.x <= 1.1 && v.y >= -1.1 && v.y <= 1.1
  return out
}

const raycaster = new Raycaster()
const pointer = new Vector2()

/** Walk up from an object to the nearest ancestor with userData.pickId. */
export function findPickId(object: Object3D | null): string | null {
  let current: Object3D | null = object
  while (current) {
    const id = current.userData?.pickId
    if (typeof id === 'string' && id) return id
    current = current.parent
  }
  return null
}

/** Collect pickable roots (objects carrying a pickId) under root. */
export function collectPickables(root: Object3D): Object3D[] {
  const out: Object3D[] = []
  root.traverseVisible((object) => {
    if (typeof object.userData?.pickId === 'string') out.push(object)
  })
  return out
}

/**
 * Raycast at client coordinates; return the pickId of the nearest hit that
 * has one (on itself or an ancestor), else null.
 */
export function pick(root: Object3D, camera: Camera, rect: DOMRect, clientX: number, clientY: number): string | null {
  const pickables = collectPickables(root)
  if (!pickables.length) return null
  pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
  raycaster.setFromCamera(pointer, camera)
  // Hit what the camera can see, including objects on non-default layers.
  raycaster.layers.mask = camera.layers.mask
  const hits = raycaster.intersectObjects(pickables, true)
  for (const hit of hits) {
    const id = findPickId(hit.object)
    if (id) return id
  }
  return null
}
