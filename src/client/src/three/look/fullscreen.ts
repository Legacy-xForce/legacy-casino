/** Tiny full-screen pass helper for internal render-to-texture work (blur, bake). */
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  OrthographicCamera,
  type ShaderMaterial,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'

const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
camera.userData.internal = true
let triangle: BufferGeometry | null = null

function geometry(): BufferGeometry {
  if (!triangle) {
    triangle = new BufferGeometry()
    triangle.setAttribute('position', new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3))
    triangle.setAttribute('uv', new Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2))
  }
  return triangle
}

export class FullScreenQuad {
  private mesh: Mesh

  constructor(material: ShaderMaterial) {
    this.mesh = new Mesh(geometry(), material)
    this.mesh.frustumCulled = false
  }

  get material(): ShaderMaterial {
    return this.mesh.material as ShaderMaterial
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.render(this.mesh, camera)
    renderer.setRenderTarget(previous)
  }

  dispose(): void {
    this.material.dispose()
  }
}

/** Separable 9-tap gaussian using linear filtering (5 fetches per pass). */
export const blurShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tInput;
    uniform vec2 direction; // texel step * radius
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tInput, vUv) * 0.2270270270;
      vec2 o1 = direction * 1.3846153846;
      vec2 o2 = direction * 3.2307692308;
      c += texture2D(tInput, vUv + o1) * 0.3162162162;
      c += texture2D(tInput, vUv - o1) * 0.3162162162;
      c += texture2D(tInput, vUv + o2) * 0.0702702703;
      c += texture2D(tInput, vUv - o2) * 0.0702702703;
      gl_FragColor = c;
    }`,
}
