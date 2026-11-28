/**
 * Asset loading with aggregated 0..1 progress for GameScene.load().
 *
 *   async load(onProgress) {
 *     const assets = new AssetLoader(onProgress)
 *     const [cabinet, atlas] = await Promise.all([
 *       assets.gltf('/assets/slots/cabinet.glb'),
 *       assets.texture('/assets/slots/symbols.png', { srgb: true }),
 *       assets.run(() => buildProceduralStuff()),   // counts towards progress too
 *     ])
 *     this.assets = assets                          // dispose() frees what it loaded
 *   }
 *
 * glTF supports meshopt compression. KTX2 needs transcoder files in /public
 * (not shipped yet); prefer PNG/JPEG/WebP until then.
 */
import { SRGBColorSpace, TextureLoader, type Texture } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { disposeObject } from './dispose'

export class AssetLoader {
  private total = 0
  private done = 0
  private reported = 0
  private textures: Texture[] = []
  private models: GLTF[] = []

  constructor(private readonly onProgress: (fraction: number) => void = () => {}) {}

  get progress(): number {
    return this.reported
  }

  private report(): void {
    const value = this.total ? Math.min(1, this.done / this.total) : 1
    // Never step backwards when new tasks are registered later.
    this.reported = Math.max(this.reported, value)
    this.onProgress(this.reported)
  }

  /** Track any promise (or async function) as `weight` units of progress. */
  async track<T>(work: Promise<T> | (() => Promise<T>), weight = 1): Promise<T> {
    this.total += weight
    try {
      return await (typeof work === 'function' ? work() : work)
    } finally {
      this.done += weight
      this.report()
    }
  }

  /**
   * Run synchronous procedural work as a progress step. Yields to the browser
   * first so the loading bar can paint between heavy steps.
   */
  run<T>(work: () => T, weight = 1): Promise<T> {
    return this.track(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      return work()
    }, weight)
  }

  texture(url: string, options: { srgb?: boolean; flipY?: boolean } = {}): Promise<Texture> {
    return this.track(async () => {
      const texture = await new TextureLoader().loadAsync(url)
      if (options.srgb) texture.colorSpace = SRGBColorSpace
      if (options.flipY !== undefined) texture.flipY = options.flipY
      this.textures.push(texture)
      return texture
    })
  }

  gltf(url: string, weight = 3): Promise<GLTF> {
    return this.track(async () => {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ])
      const loader = new GLTFLoader()
      loader.setMeshoptDecoder(MeshoptDecoder)
      const gltf = await loader.loadAsync(url)
      this.models.push(gltf)
      return gltf
    }, weight)
  }

  /** Free everything this loader loaded. */
  dispose(): void {
    this.textures.forEach((texture) => texture.dispose())
    this.models.forEach((gltf) => disposeObject(gltf.scene))
    this.textures = []
    this.models = []
  }
}
