/**
 * Soft contact shadows: an orthographic depth render from below, blurred, on a
 * transparent plane. Cheap enough for every tier; pairs with (or replaces, on
 * low) the key light's shadow map.
 *
 *   const shadows = new ContactShadows({ size: [6, 4], resolution: context.settings.contactShadowSize })
 *   shadows.position.y = 0.001
 *   scene.add(shadows)
 *   shadows.needsUpdate = true      // after moving things (or set shadows.auto = true)
 *
 * Objects with userData.noContactShadow, and transparent materials that do not
 * write depth (glows, beams, glass), are excluded.
 */
import {
  Camera,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Material,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { blurShader, FullScreenQuad } from './fullscreen'

export interface ContactShadowOptions {
  size?: [number, number]
  /** Render target size in px. */
  resolution?: number
  /** How far above the plane objects still cast (world units). */
  height?: number
  /** Blur radius in texels. */
  blur?: number
  darkness?: number
  opacity?: number
  /** Re-render every frame (for moving objects). Default false: set needsUpdate. */
  auto?: boolean
}

export class ContactShadows extends Group {
  auto: boolean
  needsUpdate = true
  blur: number
  private target: WebGLRenderTarget
  private blurTarget: WebGLRenderTarget
  private readonly plane: Mesh<PlaneGeometry, MeshBasicMaterial>
  private readonly camera: OrthographicCamera
  private readonly depthMaterial: MeshDepthMaterial
  private readonly blurQuad = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { tInput: { value: null }, direction: { value: new Vector2() } },
      ...blurShader,
      depthTest: false,
      depthWrite: false,
    }),
  )
  private rendering = false
  private readonly hidden: Object3D[] = []

  constructor(options: ContactShadowOptions = {}) {
    super()
    const { size = [6, 6], resolution = 512, height = 1.2, blur = 3, darkness = 1.4, opacity = 0.85, auto = false } = options
    this.name = 'contact-shadows'
    this.auto = auto
    this.blur = blur
    this.userData.noContactShadow = true
    const aspect = size[0] / size[1]
    const rw = aspect >= 1 ? resolution : Math.round(resolution * aspect)
    const rh = aspect >= 1 ? Math.round(resolution / aspect) : resolution
    const rtOptions = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false }
    this.target = new WebGLRenderTarget(rw, rh, rtOptions)
    this.blurTarget = new WebGLRenderTarget(rw, rh, { ...rtOptions, depthBuffer: false })

    const geometry = new PlaneGeometry(size[0], size[1]).rotateX(Math.PI / 2)
    this.plane = new Mesh(
      geometry,
      new MeshBasicMaterial({ map: this.target.texture, opacity, transparent: true, depthWrite: false, toneMapped: false }),
    )
    this.plane.scale.y = -1
    this.plane.renderOrder = 1
    this.plane.userData.noContactShadow = true
    this.plane.onBeforeRender = (renderer, scene, camera) => this.render(renderer, scene, camera)
    this.add(this.plane)

    this.camera = new OrthographicCamera(-size[0] / 2, size[0] / 2, size[1] / 2, -size[1] / 2, 0, height)
    this.camera.rotation.x = Math.PI / 2
    this.camera.userData.internal = true
    this.add(this.camera)

    this.depthMaterial = new MeshDepthMaterial()
    this.depthMaterial.userData.darkness = { value: darkness }
    this.depthMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = this.depthMaterial.userData.darkness
      shader.fragmentShader = /* glsl */ `
        uniform float darkness;
        ${shader.fragmentShader.replace(
          'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
          'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );',
        )}`
    }
    this.depthMaterial.depthTest = false
    this.depthMaterial.depthWrite = false
  }

  get opacity(): number {
    return this.plane.material.opacity
  }
  set opacity(value: number) {
    this.plane.material.opacity = value
  }

  private excluded(object: Object3D): boolean {
    if (object.userData.noContactShadow) return true
    const material = (object as Mesh).material as Material | undefined
    if (material && !Array.isArray(material) && material.transparent && !material.depthWrite) return true
    return (
      (object as unknown as { isPoints?: boolean }).isPoints === true || (object as unknown as { isSprite?: boolean }).isSprite === true
    )
  }

  private render(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    if (this.rendering || camera.userData.internal) return
    if (!this.auto && !this.needsUpdate) return
    this.rendering = true
    this.needsUpdate = false
    this.hidden.length = 0
    scene.traverseVisible((object) => {
      if (object !== scene && this.excluded(object)) this.hidden.push(object)
    })
    for (const object of this.hidden) object.visible = false

    const previousTarget = renderer.getRenderTarget()
    const previousOverride = scene.overrideMaterial
    const previousBackground = scene.background
    const previousShadow = renderer.shadowMap.autoUpdate
    const previousAlpha = renderer.getClearAlpha()
    scene.overrideMaterial = this.depthMaterial
    scene.background = null
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(this.target)
    renderer.setClearAlpha(0)
    renderer.clear()
    renderer.render(scene, this.camera)
    scene.overrideMaterial = previousOverride
    scene.background = previousBackground

    const material = this.blurQuad.material
    const tw = 1 / this.target.width
    const th = 1 / this.target.height
    for (const scale of [1, 0.5]) {
      material.uniforms.tInput!.value = this.target.texture
      material.uniforms.direction!.value.set(tw * this.blur * scale, 0)
      this.blurQuad.render(renderer, this.blurTarget)
      material.uniforms.tInput!.value = this.blurTarget.texture
      material.uniforms.direction!.value.set(0, th * this.blur * scale)
      this.blurQuad.render(renderer, this.target)
    }

    renderer.setClearAlpha(previousAlpha)
    renderer.setRenderTarget(previousTarget)
    renderer.shadowMap.autoUpdate = previousShadow
    for (const object of this.hidden) object.visible = true
    this.hidden.length = 0
    this.rendering = false
  }

  /** Change the target size (call from setQuality). */
  setResolution(resolution: number): void {
    const aspect = this.target.width / this.target.height
    const rw = aspect >= 1 ? resolution : Math.round(resolution * aspect)
    const rh = aspect >= 1 ? Math.round(resolution / aspect) : resolution
    this.target.setSize(rw, rh)
    this.blurTarget.setSize(rw, rh)
    this.needsUpdate = true
  }

  dispose(): void {
    this.target.dispose()
    this.blurTarget.dispose()
    this.plane.geometry.dispose()
    this.plane.material.dispose()
    this.depthMaterial.dispose()
    this.blurQuad.dispose()
  }
}
