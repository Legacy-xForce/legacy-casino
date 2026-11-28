/**
 * Neon: many glass tubes in ONE draw call. Every stroke is a tube along a polyline
 * or curve with its own colour, brightness and group; groups can be brightened
 * at runtime (hover a station, its outline flares) without new draws.
 *
 *   const neon = new NeonSet(bag, [
 *     { points: [[-1, 2, -5], [1, 2, -5]], color: palette.studioMagenta, intensity: 4, group: 0 },
 *     { curve: someCurve, color: palette.studioCyan, closed: true, group: 1 },
 *   ])
 *   neon.setGroup(1, 1.6)   // multiplier
 *   neon.update(elapsed)    // gentle tube hum (off when `still`)
 *
 * The tube has a hot white-ish core and a saturated edge (view-facing falloff),
 * so bloom turns it into a convincing sign. Unlit, no tone mapping, no fog.
 */
import {
  BufferAttribute,
  CatmullRomCurve3,
  Color,
  CurvePath,
  LineCurve3,
  Mesh,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type ColorRepresentation,
  type Curve,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'

export interface NeonStroke {
  points?: readonly (readonly [number, number, number] | Vector3)[]
  curve?: Curve<Vector3>
  closed?: boolean
  /** Tube radius in metres (default 0.012). */
  radius?: number
  color: ColorRepresentation
  /** HDR multiplier (default 4). */
  intensity?: number
  /** 0..7; brightness can be driven per group. */
  group?: number
  /** Tube segments along the curve (default from length). */
  segments?: number
  /** Polylines keep sharp corners (default); `smooth` runs a Catmull-Rom through the points. */
  smooth?: boolean
}

const MAX_GROUPS = 8

/** A polyline curve: straight runs, sharp corners (neon is bent glass, not a spline). */
function polyline(points: Vector3[], closed: boolean): Curve<Vector3> {
  const path = new CurvePath<Vector3>()
  const pts = closed ? [...points, points[0]!] : points
  for (let i = 0; i < pts.length - 1; i += 1) path.add(new LineCurve3(pts[i]!, pts[i + 1]!))
  return path
}

export class NeonSet extends Mesh<BufferGeometry, ShaderMaterial> {
  constructor(bag: DisposeBag, strokes: readonly NeonStroke[]) {
    const parts: BufferGeometry[] = []
    const c = new Color()
    for (const stroke of strokes) {
      const closed = !!stroke.closed
      const curve =
        stroke.curve ??
        (() => {
          const pts = (stroke.points ?? []).map((p) => (p instanceof Vector3 ? p.clone() : new Vector3(p[0], p[1], p[2])))
          return stroke.smooth ? new CatmullRomCurve3(pts, closed, 'centripetal') : polyline(pts, closed)
        })()
      const length = curve.getLength()
      const corners = stroke.points && !stroke.smooth ? stroke.points.length * 6 : 0
      const segments = stroke.segments ?? Math.min(400, Math.max(8, Math.round(length * 24) + corners))
      // A closed polyline is already a loop; the tube must not close it again with a twist.
      const tube = new TubeGeometry(curve, segments, stroke.radius ?? 0.012, 6, closed && (!!stroke.curve || !!stroke.smooth))
      const n = tube.attributes.position!.count
      c.set(stroke.color).multiplyScalar(stroke.intensity ?? 4)
      const colours = new Float32Array(n * 3)
      const groups = new Float32Array(n)
      for (let i = 0; i < n; i += 1) {
        colours[i * 3] = c.r
        colours[i * 3 + 1] = c.g
        colours[i * 3 + 2] = c.b
        groups[i] = stroke.group ?? 0
      }
      tube.setAttribute('aColor', new BufferAttribute(colours, 3))
      tube.setAttribute('aGroup', new BufferAttribute(groups, 1))
      tube.deleteAttribute('uv')
      parts.push(tube)
    }
    const merged = parts.length ? mergeGeometries(parts)! : new TubeGeometry()
    parts.forEach((g) => g.dispose())
    const material = new ShaderMaterial({
      name: 'neon',
      toneMapped: false,
      uniforms: {
        gain: { value: new Array(MAX_GROUPS).fill(1) },
        time: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aGroup;
        uniform float gain[${MAX_GROUPS}];
        uniform float time;
        varying vec3 vColor;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          int g = int(aGroup + 0.5);
          float k = gain[0];
          ${Array.from({ length: MAX_GROUPS - 1 }, (_, i) => `if (g == ${i + 1}) k = gain[${i + 1}];`).join('\n          ')}
          // Mains hum: a faint, slow shimmer that differs per group.
          k *= 1.0 + 0.035 * sin(time * 2.3 + aGroup * 1.7);
          vColor = aColor * k;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          float facing = abs(dot(normalize(vNormalView), normalize(-vViewPos)));
          // Saturated glass at the edge, a hotter, whiter core where we look straight in.
          vec3 edge = vColor * (0.45 + 0.55 * facing);
          float core = pow(facing, 6.0);
          vec3 hot = mix(edge, vec3(max(max(vColor.r, vColor.g), vColor.b)) * 0.9, core * 0.45);
          gl_FragColor = vec4(hot, 1.0);
        }`,
    })
    super(bag.track(merged), bag.track(material))
    this.name = 'neon'
    this.userData.noContactShadow = true
    this.frustumCulled = false
  }

  /** Brightness multiplier for a group (1 = as built). */
  setGroup(group: number, gain: number): void {
    ;(this.material.uniforms.gain!.value as number[])[group] = gain
  }

  update(elapsed: number): void {
    this.material.uniforms.time!.value = elapsed
  }
}
