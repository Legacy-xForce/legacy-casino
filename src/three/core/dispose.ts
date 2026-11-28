/**
 * Disposal helpers. Every scene must free what it created:
 *
 *   const bag = new DisposeBag()
 *   const mat = bag.track(materials.brass())
 *   ...
 *   dispose() { disposeObject(this.scene); bag.dispose() }
 *
 * disposeObject frees geometries, materials and every texture they reference
 * (including ShaderMaterial uniforms). Shared cached textures from
 * look/textures are safe to dispose: three re-uploads them on next use.
 */
import type { Material, Object3D, Texture } from 'three'

interface Disposable {
  dispose(): void
}

function isTexture(value: unknown): value is Texture {
  return !!value && typeof value === 'object' && (value as Texture).isTexture === true
}

/** Dispose a material and every texture it references. */
export function disposeMaterial(material: Material): void {
  const record = material as unknown as Record<string, unknown>
  for (const key of Object.keys(record)) {
    const value = record[key]
    if (isTexture(value)) value.dispose()
  }
  const uniforms = (material as unknown as { uniforms?: Record<string, { value: unknown }> }).uniforms
  if (uniforms) {
    for (const uniform of Object.values(uniforms)) {
      const value = uniform?.value
      if (isTexture(value)) value.dispose()
      else if (Array.isArray(value)) value.forEach((item) => isTexture(item) && item.dispose())
    }
  }
  material.dispose()
}

/** Dispose all geometries, materials and textures under root. Does not remove it from its parent. */
export function disposeObject(root: Object3D): void {
  const materials = new Set<Material>()
  root.traverse((object) => {
    const mesh = object as Object3D & {
      geometry?: Disposable
      material?: Material | Material[]
      dispose?: () => void
      isInstancedMesh?: boolean
    }
    mesh.geometry?.dispose()
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => materials.add(m))
    else if (mesh.material) materials.add(mesh.material)
    // InstancedMesh, troika Text and similar own GPU buffers of their own.
    if (mesh.isInstancedMesh || (object as unknown as { isTroikaText?: boolean }).isTroikaText) mesh.dispose?.()
  })
  materials.forEach(disposeMaterial)
}

/** Collects anything with dispose() and frees it all at once, newest first. */
export class DisposeBag {
  private items: Disposable[] = []

  track<T extends Disposable>(item: T): T {
    this.items.push(item)
    return item
  }

  /** Track a cleanup function. */
  defer(fn: () => void): void {
    this.items.push({ dispose: fn })
  }

  dispose(): void {
    const items = this.items.reverse()
    this.items = []
    for (const item of items) {
      try {
        item.dispose()
      } catch (error) {
        console.error('[three] dispose failed', error)
      }
    }
  }
}
