/**
 * Stage: hosts one GameScene on the shared renderer. Owns the frame loop,
 * resize, quality, post-processing, anchors, picking and context-loss rebuild.
 * GameStage.vue is the only expected user; scenes never touch it directly
 * (they get a StageContext).
 */
import type { Vector3 } from 'three'
import type { Anchor, EnvironmentPreset, GameScene, GameSceneFactory, QualitySettings, QualityTier, StageContext, Viewport } from './types'
import { FrameLoop } from './loop'
import { getDetection, getSharedRenderer } from './renderer'
import { onQualityOverride, QUALITY, ResolutionScaler, resolveTier } from './quality'
import { pick, projectToScreen } from './projection'
import { clearEnvironmentCache, getEnvironment } from '../look/environment'
import { PostPipeline } from '../look/post'
import { setTextureAnisotropy } from '../look/textures'

export interface StageOptions {
  host: HTMLElement
  factory: () => Promise<GameSceneFactory>
  reducedMotion?: boolean
  /** Freeze the clock at this many seconds (screenshots). */
  frozenTime?: number | null
  /** Force a tier (otherwise ?tier= > user override > detected). */
  tier?: QualityTier
  onProgress?: (fraction: number) => void
  onAnchors?: (anchors: Anchor[]) => void
  onCue?: (cue: { type: string; [key: string]: unknown }) => void
  /** Scene ready (after load) — and again after a context-loss rebuild. null when torn down. */
  onScene?: (scene: GameScene | null) => void
  onError?: (error: unknown) => void
  onContextLost?: () => void
}

export interface StageStats {
  fps: number
  frameMs: number
  drawCalls: number
  triangles: number
  geometries: number
  textures: number
  programs: number
  pixelRatio: number
  scale: number
  tier: QualityTier
  awake: boolean
  width: number
  height: number
}

let owner: Stage | null = null

export class Stage {
  readonly renderer = getSharedRenderer()
  readonly loop: FrameLoop
  post: PostPipeline | null = null
  scene: GameScene | null = null
  tier: QualityTier
  settings: QualitySettings
  readonly context: StageContext
  readonly stats: StageStats
  private factory: GameSceneFactory | null = null
  private readonly scaler: ResolutionScaler
  private readonly pointer = { x: 0, y: 0 }
  private reducedMotion: boolean
  private viewport: Viewport = { width: 1, height: 1, pixelRatio: 1, portrait: false }
  private anchorsIn: { id: string; position: Vector3 }[] = []
  private anchorsOut: Anchor[] = []
  private resizeObserver: ResizeObserver
  private intersectionObserver: IntersectionObserver
  private disposed = false
  private failed = false
  private loading: Promise<void> | null = null
  private generation = 0
  private fpsFrames = 0
  private fpsSince = performance.now()
  private readonly cleanups: (() => void)[] = []

  constructor(private readonly options: StageOptions) {
    // Only one stage owns the shared canvas; a newer one takes it over.
    if (owner && owner !== this) owner.dispose()
    owner = this
    const detection = getDetection()
    this.tier = options.tier ?? resolveTier(detection.tier)
    this.settings = QUALITY[this.tier]
    this.scaler = new ResolutionScaler(this.settings.targetFrameMs)
    this.reducedMotion = !!options.reducedMotion
    this.loop = new FrameLoop((dt, elapsed, info) => this.frame(dt, elapsed, info), { frozenTime: options.frozenTime ?? null })
    this.renderer.info.autoReset = false
    setTextureAnisotropy(this.renderer.capabilities.getMaxAnisotropy())
    this.stats = {
      fps: 0,
      frameMs: 0,
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      programs: 0,
      pixelRatio: 1,
      scale: 1,
      tier: this.tier,
      awake: false,
      width: 0,
      height: 0,
    }

    const stage = this
    this.context = {
      renderer: this.renderer,
      get quality() {
        return stage.tier
      },
      get settings() {
        return stage.settings
      },
      get reducedMotion() {
        return stage.reducedMotion
      },
      get viewport() {
        return stage.viewport
      },
      get pointer() {
        return stage.pointer
      },
      get frozenTime() {
        return stage.loop.frozenTime
      },
      environment: (preset: EnvironmentPreset) => getEnvironment(this.renderer, preset),
      setAnchors: (anchors) => {
        this.anchorsIn = anchors
      },
      emit: (cue) => this.options.onCue?.(cue),
      keepAwake: () => this.loop.keepAwake(),
      invalidate: () => this.loop.invalidate(),
    }

    const canvas = this.renderer.domElement
    options.host.appendChild(canvas)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(options.host)
    this.intersectionObserver = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1]
      if (entry) this.loop.setInView(entry.isIntersecting)
    })
    this.intersectionObserver.observe(options.host)

    const onPointerMove = (event: PointerEvent) => {
      if (this.reducedMotion || event.pointerType === 'touch') return
      const rect = options.host.getBoundingClientRect()
      this.pointer.x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1))
      this.pointer.y = Math.max(-1, Math.min(1, -(((event.clientY - rect.top) / rect.height) * 2 - 1)))
      this.loop.wake(900)
    }
    const onPointerLeave = () => {
      this.pointer.x = 0
      this.pointer.y = 0
      this.loop.wake(1500)
    }
    options.host.addEventListener('pointermove', onPointerMove, { passive: true })
    options.host.addEventListener('pointerleave', onPointerLeave)
    this.cleanups.push(() => {
      options.host.removeEventListener('pointermove', onPointerMove)
      options.host.removeEventListener('pointerleave', onPointerLeave)
    })

    const onLost = (event: Event) => {
      event.preventDefault()
      this.loop.stop()
      this.options.onContextLost?.()
    }
    const onRestored = () => void this.rebuild()
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    this.cleanups.push(() => {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
    })

    if (!options.tier) {
      this.cleanups.push(onQualityOverride(() => this.setQuality(resolveTier(detection.tier))))
    }
  }

  /** Load the factory and scene, then start rendering. Rejects on failure. */
  start(): Promise<void> {
    if (!this.loading) this.loading = this.mount()
    return this.loading
  }

  private async mount(): Promise<void> {
    const generation = ++this.generation
    if (!this.factory) this.factory = await this.options.factory()
    if (this.disposed || generation !== this.generation) return
    const scene = this.factory(this.context)
    this.scene = scene
    this.resize(false)
    try {
      await scene.load((fraction) => this.options.onProgress?.(fraction))
    } catch (error) {
      if (this.scene === scene) this.scene = null
      scene.dispose()
      throw error
    }
    if (this.disposed || generation !== this.generation) {
      scene.dispose()
      return
    }
    this.post = new PostPipeline(this.renderer, this.settings, scene.scene, scene.camera)
    this.post.frozen = this.loop.frozenTime !== null
    this.resize(true)
    try {
      // Compile shaders up front (parallel where supported) to avoid first-frame jank.
      await this.renderer.compileAsync(scene.scene, scene.camera)
    } catch {
      /* not fatal */
    }
    if (this.disposed || generation !== this.generation) return
    this.options.onScene?.(scene)
    this.loop.invalidate()
    this.loop.wake(1500)
    this.loop.start()
  }

  private teardownScene(): void {
    this.options.onScene?.(null)
    this.scene?.dispose()
    this.scene = null
    this.post?.dispose()
    this.post = null
    this.anchorsIn = []
    this.anchorsOut = []
    this.options.onAnchors?.([])
  }

  /** Context restored: rebuild everything GPU-side and let the director sync. */
  private async rebuild(): Promise<void> {
    if (this.disposed) return
    this.loop.stop()
    this.teardownScene()
    clearEnvironmentCache()
    this.loading = this.mount()
    try {
      await this.loading
    } catch (error) {
      this.fail(error)
    }
  }

  private fail(error: unknown): void {
    if (this.failed) return
    this.failed = true
    console.error('[stage] failed', error)
    this.loop.stop()
    this.options.onError?.(error)
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value
    if (value) {
      this.pointer.x = 0
      this.pointer.y = 0
    }
    this.loop.invalidate()
  }

  setQuality(tier: QualityTier): void {
    if (tier === this.tier) return
    this.tier = tier
    this.settings = QUALITY[tier]
    this.stats.tier = tier
    this.scaler.scale = 1
    this.scaler.reset(this.settings.targetFrameMs)
    this.post?.setSettings(this.settings)
    this.scene?.setQuality(tier)
    this.resize()
  }

  /** Tap picking: the pickId under the pointer, or null. Calls scene.onPick. */
  pickAt(clientX: number, clientY: number): string | null {
    const scene = this.scene
    if (!scene) return null
    const id = pick(scene.scene, scene.camera, this.options.host.getBoundingClientRect(), clientX, clientY)
    if (id) scene.onPick?.(id)
    return id
  }

  /** Hover test without side effects. */
  hitTest(clientX: number, clientY: number): string | null {
    const scene = this.scene
    return scene ? pick(scene.scene, scene.camera, this.options.host.getBoundingClientRect(), clientX, clientY) : null
  }

  private resize(layout = true): void {
    const host = this.options.host
    const width = Math.max(1, host.clientWidth)
    const height = Math.max(1, host.clientHeight)
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    const pixelRatio = Math.max(0.5, Math.min(dpr, this.settings.maxPixelRatio) * this.scaler.scale)
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    this.post?.setSize(width, height)
    this.viewport = { width, height, pixelRatio, portrait: height > width }
    this.stats.pixelRatio = Math.round(pixelRatio * 100) / 100
    this.stats.scale = this.scaler.scale
    this.stats.width = width
    this.stats.height = height
    const scene = this.scene
    if (scene) {
      scene.camera.aspect = width / height
      scene.camera.updateProjectionMatrix()
      if (layout && this.post) scene.layout(this.viewport) // only once loaded
    }
    this.loop.invalidate()
  }

  private frame(dt: number, elapsed: number, info: { awake: boolean; intervalMs: number }): void {
    const scene = this.scene
    const post = this.post
    if (!scene || !post || this.failed) return
    if (info.awake && this.loop.frozenTime === null && this.scaler.sample(info.intervalMs)) this.resize(false)
    const started = performance.now()
    try {
      this.renderer.info.reset()
      scene.update(dt, elapsed)
      post.apply(scene.post)
      post.render(dt)
    } catch (error) {
      this.fail(error)
      return
    }
    this.projectAnchors()
    this.updateStats(started, info.awake)
  }

  private projectAnchors(): void {
    const scene = this.scene
    if (!scene || !this.options.onAnchors) return
    const { width, height } = this.viewport
    const next: Anchor[] = []
    let changed = this.anchorsIn.length !== this.anchorsOut.length
    for (let i = 0; i < this.anchorsIn.length; i += 1) {
      const input = this.anchorsIn[i]!
      const anchor = projectToScreen(input.position, scene.camera, width, height, { id: input.id, x: 0, y: 0, visible: false })
      anchor.x = Math.round(anchor.x * 2) / 2
      anchor.y = Math.round(anchor.y * 2) / 2
      const previous = this.anchorsOut[i]
      if (
        !previous ||
        previous.id !== anchor.id ||
        previous.x !== anchor.x ||
        previous.y !== anchor.y ||
        previous.visible !== anchor.visible
      )
        changed = true
      next.push(anchor)
    }
    if (!changed) return
    this.anchorsOut = next
    this.options.onAnchors(next)
  }

  private updateStats(started: number, awake: boolean): void {
    const info = this.renderer.info
    const stats = this.stats
    stats.frameMs = Math.round((performance.now() - started) * 100) / 100
    stats.drawCalls = info.render.calls
    stats.triangles = info.render.triangles
    stats.geometries = info.memory.geometries
    stats.textures = info.memory.textures
    stats.programs = info.programs?.length ?? 0
    stats.awake = awake
    this.fpsFrames += 1
    const now = performance.now()
    if (now - this.fpsSince >= 1000) {
      stats.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsSince))
      this.fpsFrames = 0
      this.fpsSince = now
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation += 1
    this.loop.dispose()
    this.resizeObserver.disconnect()
    this.intersectionObserver.disconnect()
    this.cleanups.forEach((cleanup) => cleanup())
    this.teardownScene()
    const canvas = this.renderer.domElement
    if (canvas.parentElement === this.options.host) this.options.host.removeChild(canvas)
    this.renderer.renderLists.dispose()
    if (owner === this) owner = null
  }
}
