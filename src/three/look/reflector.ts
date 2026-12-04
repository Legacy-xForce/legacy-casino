/**
 * Blurred planar reflective floor (glossy stone / lacquer deck).
 *
 *   const floor = new ReflectiveFloor({ size: [30, 30], resolution: context.settings.reflectionSize })
 *   scene.add(floor)
 *   setQuality() { floor.setResolution(context.settings.reflectionSize) }
 *
 * The mirror image is rendered in the floor's onBeforeRender (like three's
 * Reflector), blurred, then mixed by roughness and Fresnel into the floor's
 * own physically based shading. Resolution 0 = environment reflections only.
 */
import {
  Camera,
  Color,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type ColorRepresentation,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { palette } from './palette'
import * as tex from './textures'
import { blurShader, FullScreenQuad } from './fullscreen'

export interface ReflectiveFloorOptions {
  size?: [number, number]
  /** Longest side of the reflection target in px; 0 disables the realtime mirror. */
  resolution?: number
  color?: ColorRepresentation
  /** Base roughness of the floor's own shading (softbox highlights). */
  roughness?: number
  /** 0..1 overall reflection strength. */
  mirror?: number
  /** Reflection seen looking straight down, before Fresnel raises it at grazing angles. */
  minReflectance?: number
  /** 0..1 how much of the blurred image to use (more = satin, less = mirror). */
  blur?: number
  /** Screen-space distortion from the normal map. */
  distortion?: number
  /** Texture repeat of the roughness/normal maps. */
  repeat?: number
  /**
   * Scale of the floor's own specular (environment and lights; the planar
   * mirror is not affected). The mirror already reflects the scene; full
   * strength would also smear the room's softboxes and area lights across the
   * floor when seen from above. Default 0.15.
   */
  specular?: number
}

const tmp = {
  normal: new Vector3(),
  reflectorWorld: new Vector3(),
  cameraWorld: new Vector3(),
  rotation: new Matrix4(),
  lookAt: new Vector3(),
  view: new Vector3(),
  target: new Vector3(),
  plane: new Plane(),
  clip: new Vector4(),
  q: new Vector4(),
  size: new Vector2(),
}

export class ReflectiveFloor extends Mesh<PlaneGeometry, MeshPhysicalMaterial> {
  readonly isReflectiveFloor = true
  private sharp: WebGLRenderTarget | null = null
  private blurA: WebGLRenderTarget | null = null
  private blurB: WebGLRenderTarget | null = null
  private readonly blurQuad = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { tInput: { value: null }, direction: { value: new Vector2() } },
      ...blurShader,
      depthTest: false,
      depthWrite: false,
    }),
  )
  private readonly reflectionCamera = new PerspectiveCamera()
  private readonly textureMatrix = new Matrix4()
  private resolution = 0
  private rendering = false
  private readonly uniforms = {
    tReflect: { value: null as unknown },
    tReflectBlur: { value: null as unknown },
    reflectMatrix: { value: this.textureMatrix },
    mirror: { value: 1 },
    minReflectance: { value: 0.1 },
    blurMix: { value: 0.5 },
    distortion: { value: 0.12 },
    envSpecular: { value: 0.15 },
  }

  constructor(options: ReflectiveFloorOptions = {}) {
    const {
      size = [40, 40],
      resolution = 1024,
      color = palette.floor,
      roughness = 0.28,
      mirror = 1,
      minReflectance = 0.1,
      blur = 0.55,
      distortion = 0.12,
      repeat = 6,
      specular = 0.15,
    } = options
    const geometry = new PlaneGeometry(size[0], size[1])
    geometry.rotateX(-Math.PI / 2)
    const material = new MeshPhysicalMaterial({
      name: 'reflective-floor',
      color: new Color(color),
      roughness,
      roughnessMap: tex.tiled(tex.floorRoughness(), repeat),
      normalMap: tex.tiled(tex.floorNormal(), repeat / 2),
      normalScale: new Vector2(0.15, 0.15),
      metalness: 0,
      clearcoat: 0.5,
      clearcoatRoughness: 0.12,
    })
    super(geometry, material)
    this.name = 'reflective-floor'
    this.receiveShadow = true
    this.reflectionCamera.userData.internal = true
    this.uniforms.mirror.value = mirror
    this.uniforms.minReflectance.value = minReflectance
    this.uniforms.blurMix.value = blur
    this.uniforms.distortion.value = distortion
    this.uniforms.envSpecular.value = specular
    this.patchMaterial()
    this.setResolution(resolution)
  }

  get mirror(): number {
    return this.uniforms.mirror.value
  }
  set mirror(value: number) {
    this.uniforms.mirror.value = value
  }
  get blur(): number {
    return this.uniforms.blurMix.value
  }
  set blur(value: number) {
    this.uniforms.blurMix.value = value
  }
  get minReflectance(): number {
    return this.uniforms.minReflectance.value
  }
  set minReflectance(value: number) {
    this.uniforms.minReflectance.value = value
  }

  /** Change the reflection target size (call from setQuality). 0 = off. */
  setResolution(resolution: number): void {
    if (resolution === this.resolution) return
    const wasOn = this.resolution > 0
    this.resolution = resolution
    this.disposeTargets()
    if (resolution > 0) {
      const options = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false }
      this.sharp = new WebGLRenderTarget(resolution, resolution, { ...options, depthBuffer: true })
      this.blurA = new WebGLRenderTarget(resolution / 2, resolution / 2, { ...options, depthBuffer: false })
      this.blurB = this.blurA.clone()
      this.uniforms.tReflect.value = this.sharp.texture
      this.uniforms.tReflectBlur.value = this.blurA.texture
    } else {
      this.uniforms.tReflect.value = null
      this.uniforms.tReflectBlur.value = null
    }
    if (wasOn !== resolution > 0) {
      this.material.defines = { ...(this.material.defines ?? {}), USE_PLANAR_REFLECTION: resolution > 0 ? 1 : 0 }
      this.material.needsUpdate = true
    }
  }

  private patchMaterial(): void {
    const uniforms = this.uniforms
    this.material.defines = { ...(this.material.defines ?? {}), USE_PLANAR_REFLECTION: this.resolution > 0 ? 1 : 0 }
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 reflectMatrix;\nvarying vec4 vReflectCoord;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvReflectCoord = reflectMatrix * vec4( transformed, 1.0 );')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D tReflect;
          uniform sampler2D tReflectBlur;
          uniform float mirror;
          uniform float minReflectance;
          uniform float blurMix;
          uniform float distortion;
          uniform float envSpecular;
          varying vec4 vReflectCoord;`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `radiance *= envSpecular;
          reflectedLight.directSpecular *= envSpecular;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance *= envSpecular;
            clearcoatSpecularDirect *= envSpecular;
          #endif
          #include <lights_fragment_end>`,
        )
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
          #if USE_PLANAR_REFLECTION
          {
            vec2 ruv = vReflectCoord.xy / vReflectCoord.w;
            ruv += ( normal.xy - nonPerturbedNormal.xy ) * distortion;
            vec3 sharpRefl = texture2D( tReflect, ruv ).rgb;
            vec3 blurRefl = texture2D( tReflectBlur, ruv ).rgb;
            float r = clamp( roughnessFactor * 1.6, 0.0, 1.0 );
            vec3 refl = mix( sharpRefl, blurRefl, clamp( blurMix + r * ( 1.0 - blurMix ) * 0.8, 0.0, 1.0 ) );
            float NoV = clamp( dot( nonPerturbedNormal, normalize( vViewPosition ) ), 0.0, 1.0 );
            float fresnel = minReflectance + ( 1.0 - minReflectance ) * pow( 1.0 - NoV, 5.0 );
            // Rougher patches reflect a little less, which breaks up the mirror.
            reflectedLight.indirectSpecular += refl * mirror * fresnel * ( 1.0 - r * 0.5 );
          }
          #endif`,
        )
    }
    this.material.customProgramCacheKey = () => 'reflective-floor'
  }

  override onBeforeRender(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    if (this.rendering || !this.sharp || !this.blurA || !this.blurB) return
    if (camera.userData.internal || !(camera as PerspectiveCamera).isPerspectiveCamera) return
    const main = camera as PerspectiveCamera
    const { normal, reflectorWorld, cameraWorld, rotation, lookAt, view, target, plane, clip, q } = tmp
    const reflection = this.reflectionCamera

    reflectorWorld.setFromMatrixPosition(this.matrixWorld)
    cameraWorld.setFromMatrixPosition(main.matrixWorld)
    rotation.extractRotation(this.matrixWorld)
    normal.set(0, 1, 0).applyMatrix4(rotation) // geometry was rotated to face +Y
    view.subVectors(reflectorWorld, cameraWorld)
    if (view.dot(normal) > 0) return
    view.reflect(normal).negate().add(reflectorWorld)
    rotation.extractRotation(main.matrixWorld)
    lookAt.set(0, 0, -1).applyMatrix4(rotation).add(cameraWorld)
    target.subVectors(reflectorWorld, lookAt).reflect(normal).negate().add(reflectorWorld)

    reflection.position.copy(view)
    reflection.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal)
    reflection.lookAt(target)
    reflection.far = main.far
    reflection.near = main.near
    reflection.updateMatrixWorld()
    reflection.projectionMatrix.copy(main.projectionMatrix)
    reflection.projectionMatrix.elements[8]! *= -1
    reflection.projectionMatrix.elements[12]! *= -1

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    this.textureMatrix.multiply(reflection.projectionMatrix).multiply(reflection.matrixWorldInverse).multiply(this.matrixWorld)

    // Oblique near plane so nothing below the floor shows in the mirror.
    plane.setFromNormalAndCoplanarPoint(normal, reflectorWorld).applyMatrix4(reflection.matrixWorldInverse)
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const p = reflection.projectionMatrix.elements
    q.x = (Math.sign(clip.x) + p[8]!) / p[0]!
    q.y = (Math.sign(clip.y) + p[9]!) / p[5]!
    q.z = -1
    q.w = (1 + p[10]!) / p[14]!
    clip.multiplyScalar(2 / clip.dot(q))
    p[2] = clip.x
    p[6] = clip.y
    p[10] = clip.z + 1 - 0.003
    p[14] = clip.w

    // Match the target aspect to the viewport so the mirror is not squashed.
    renderer.getDrawingBufferSize(tmp.size)
    const aspect = tmp.size.x / Math.max(1, tmp.size.y)
    const w = aspect >= 1 ? this.resolution : Math.round(this.resolution * aspect)
    const h = aspect >= 1 ? Math.round(this.resolution / aspect) : this.resolution
    if (this.sharp.width !== w || this.sharp.height !== h) {
      this.sharp.setSize(w, h)
      this.blurA.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1))
      this.blurB.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1))
    }

    this.rendering = true
    this.visible = false
    const previousTarget = renderer.getRenderTarget()
    const previousShadow = renderer.shadowMap.autoUpdate
    const previousXr = renderer.xr.enabled
    renderer.xr.enabled = false
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(this.sharp)
    renderer.state.buffers.depth.setMask(true)
    renderer.clear()
    renderer.render(scene, reflection)

    // Blur: downsample + two separable gaussian iterations at half resolution.
    const material = this.blurQuad.material
    const texel = (t: WebGLRenderTarget) => new Vector2(1 / t.width, 1 / t.height)
    let source = this.sharp
    const passes: [WebGLRenderTarget, number, number][] = [
      [this.blurB, 1, 0],
      [this.blurA, 0, 1],
      [this.blurB, 2.5, 0],
      [this.blurA, 0, 2.5],
    ]
    for (const [destination, dx, dy] of passes) {
      const step = texel(source === this.sharp ? this.blurA : source)
      material.uniforms.tInput!.value = source.texture
      material.uniforms.direction!.value.set(step.x * dx, step.y * dy)
      this.blurQuad.render(renderer, destination)
      source = destination
    }

    renderer.setRenderTarget(previousTarget)
    renderer.shadowMap.autoUpdate = previousShadow
    renderer.xr.enabled = previousXr
    const viewport = (main as PerspectiveCamera & { viewport?: Vector4 }).viewport
    if (viewport) renderer.state.viewport(viewport)
    this.visible = true
    this.rendering = false
  }

  private disposeTargets(): void {
    this.sharp?.dispose()
    this.blurA?.dispose()
    this.blurB?.dispose()
    this.sharp = this.blurA = this.blurB = null
  }

  dispose(): void {
    this.disposeTargets()
    this.blurQuad.dispose()
    this.geometry.dispose()
    this.material.roughnessMap?.dispose()
    this.material.normalMap?.dispose()
    this.material.dispose()
  }
}
