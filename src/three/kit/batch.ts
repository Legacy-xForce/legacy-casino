/**
 * Static batching: merge every plain Mesh under `root` that shares a material
 * (and the same shadow / render flags) into one mesh, baking transforms.
 * Use it on furniture that never moves after it is built, to cut draw calls in
 * scenes with many props (each draw call is paid again by the planar reflection
 * and the shadow map).
 *
 *   batchStatic(cabinet.group, bag)        // returns the number of meshes removed
 *
 * Shadow flags are OR-ed across the merged parts.
 * Skipped: InstancedMesh and Mesh subclasses (GlowTube, LedPanel, ...), multi-material
 * meshes, mirrored transforms, and anything `keep(mesh)` returns true for.
 * The merged geometries are tracked in `bag`; the originals are disposed.
 */
import { Matrix4, Mesh, type BufferGeometry, type Material, type Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'

export function batchStatic(root: Object3D, bag: DisposeBag, keep?: (mesh: Mesh) => boolean): number {
  root.updateMatrixWorld(true)
  const inverse = new Matrix4().copy(root.matrixWorld).invert()
  const buckets = new Map<string, { material: Material; meshes: Mesh[] }>()
  root.traverse((object) => {
    if (object.constructor !== Mesh) return
    const mesh = object as Mesh
    if (Array.isArray(mesh.material) || !mesh.visible || keep?.(mesh)) return
    if (mesh.matrixWorld.determinant() < 0) return
    const g = mesh.geometry
    if (Object.keys(g.morphAttributes).length) return
    const attributes = Object.keys(g.attributes).sort().join(',')
    const flags = [mesh.renderOrder, !!mesh.userData.noContactShadow, g.index ? 'i' : 'n', mesh.frustumCulled].join('|')
    const key = `${mesh.material.uuid}|${attributes}|${flags}`
    let bucket = buckets.get(key)
    if (!bucket) buckets.set(key, (bucket = { material: mesh.material, meshes: [] }))
    bucket.meshes.push(mesh)
  })

  let removed = 0
  const local = new Matrix4()
  for (const { material, meshes } of buckets.values()) {
    if (meshes.length < 2) continue
    const parts: BufferGeometry[] = meshes.map((mesh) => {
      const g = mesh.geometry.clone()
      g.applyMatrix4(local.multiplyMatrices(inverse, mesh.matrixWorld))
      return g
    })
    const merged = mergeGeometries(parts)
    parts.forEach((g) => g.dispose())
    if (!merged) continue
    merged.computeBoundingSphere()
    const first = meshes[0]!
    const batch = new Mesh(bag.track(merged), material)
    batch.name = `batch:${material.name || material.type}`
    // Static furniture: if any part casts or receives, the batch does.
    batch.castShadow = meshes.some((mesh) => mesh.castShadow)
    batch.receiveShadow = meshes.some((mesh) => mesh.receiveShadow)
    batch.renderOrder = first.renderOrder
    batch.frustumCulled = first.frustumCulled
    batch.userData.noContactShadow = !!first.userData.noContactShadow
    for (const mesh of meshes) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
    }
    root.add(batch)
    removed += meshes.length - 1
  }
  return removed
}
