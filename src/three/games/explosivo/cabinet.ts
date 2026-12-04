/**
 * The Esqueleto Explosivo cabinet, retrowave: black piano lacquer and chrome, a
 * papel-picado crown with a gold-lit calavera medallion, magenta light boxes,
 * amber marquee LEDs, a glass window over the 5×5 grid, a button deck and a
 * multiplier meter. All geometry and textures are generated here.
 *
 * World units are metres. The grid centre is at (0, GRID_Y, 0) and the cabinet's
 * front face is the plane z = FRONT.
 */
import {
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Path,
  PlaneGeometry,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { GlowTube, MarqueeBulbs } from '@/three/fx'
import { paintVillage, VILLAGE_ASPECT } from '@/shared/explosivo/villageArt'
import { canvas, canvasTexture } from './paint'

export const PITCH = 0.2
export const GRID_Y = 1.62
export const FRONT = 0.1
/** Window opening (inside the bezel). */
const WINDOW = 1.05
const BODY_W = 1.62
const BODY_BOTTOM = 0.84
const BODY_TOP = 2.27
const PLATE_Y = 2.36
const FAN_Y = 2.45
const MEDALLION = { y: 2.47, r: 0.16 }
export const METER_Y = 0.955
export const DECK_Y = 0.8
/** How far the game room raises the window and crown to fit the band's stage. */
export const BAND_LIFT = 0.4
/**
 * The floor the musicians' barrels stand on. In the lifted cabinet the window runs
 * all the way down to it, one open night scene behind the reels and the band.
 */
export const STAGE_Y = 0.905

export interface Cabinet {
  group: Group
  bulbs: MarqueeBulbs
  /** Emissive light panels and the sunburst: colour is driven by the mood. */
  panelMaterials: MeshStandardMaterial[]
  fan: ShaderMaterial
  spin: Object3D
  footLight: GlowTube
  /** Height of the grid's centre (GRID_Y plus any lift). */
  gridY: number
  /** Points used for camera framing. */
  frame: { top: number; bottom: number; width: number }
}

function roundedRect(shape: Shape | Path, x: number, y: number, w: number, h: number, r: number) {
  shape.moveTo(x + r, y)
  shape.lineTo(x + w - r, y)
  shape.quadraticCurveTo(x + w, y, x + w, y + r)
  shape.lineTo(x + w, y + h - r)
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  shape.lineTo(x + r, y + h)
  shape.quadraticCurveTo(x, y + h, x, y + h - r)
  shape.lineTo(x, y + r)
  shape.quadraticCurveTo(x, y, x + r, y)
  return shape
}

/** A rounded rectangular frame (outer minus inner), centred on the origin. */
function frameShape(outerW: number, outerH: number, innerW: number, innerH: number, outerR: number, innerR: number): Shape {
  const shape = roundedRect(new Shape(), -outerW / 2, -outerH / 2, outerW, outerH, outerR) as Shape
  shape.holes.push(roundedRect(new Path(), -innerW / 2, -innerH / 2, innerW, innerH, innerR) as Path)
  return shape
}

/** UVs from x/y positions so tiling brush maps run horizontally across a part. */
function planarUv(geometry: BufferGeometry, scale = 1): BufferGeometry {
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) * scale, pos.getY(i) * scale)
  uv.needsUpdate = true
  return geometry
}

// ---------------------------------------------------------------------------
// Painted textures

/** The calavera medallion's line drawing (white on black): its neon is the emissive map. */
function medallionLines() {
  const S = 512
  const { canvas: c, g } = canvas(S, S)
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  g.save()
  g.scale(S / 100, S / 100)
  g.strokeStyle = '#fff'
  g.fillStyle = '#fff'
  g.lineCap = 'round'
  g.lineJoin = 'round'
  // Bead border and an inner ring.
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * Math.PI * 2
    g.beginPath()
    g.arc(50 + Math.cos(a) * 45.5, 50 + Math.sin(a) * 45.5, 1.1, 0, Math.PI * 2)
    g.fill()
  }
  g.lineWidth = 0.9
  g.beginPath()
  g.arc(50, 50, 42, 0, Math.PI * 2)
  g.stroke()
  // Radiating guilloché lines behind the skull.
  g.lineWidth = 0.35
  for (let i = 0; i < 72; i += 1) {
    const a = (i / 72) * Math.PI * 2
    g.beginPath()
    g.moveTo(50 + Math.cos(a) * 33, 50 + Math.sin(a) * 33)
    g.lineTo(50 + Math.cos(a) * 41, 50 + Math.sin(a) * 41)
    g.stroke()
  }
  // Skull (drawn a little larger than its design box).
  g.translate(50, 47)
  g.scale(1.14, 1.14)
  g.translate(-50, -47)
  g.lineWidth = 1.8
  g.stroke(new Path2D('M50 17C33 17 24 29 24 43c0 9 4 15 11 18v7c0 4 3 7 7 7h16c4 0 7-3 7-7v-7c7-3 11-9 11-18C76 29 67 17 50 17Z'))
  // Eye sockets with petal rings.
  for (const cx of [39.5, 60.5]) {
    g.beginPath()
    g.arc(cx, 44, 6.4, 0, Math.PI * 2)
    g.fill()
    g.lineWidth = 0.8
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2
      g.beginPath()
      g.ellipse(cx + Math.cos(a) * 9.3, 44 + Math.sin(a) * 9.3, 2.4, 1.6, a, 0, Math.PI * 2)
      g.stroke()
    }
  }
  g.fill(new Path2D('M50 52c-2.4 0-4.4 3-4.4 5 0 1.6 1.8 2.4 4.4 2.4s4.4-.8 4.4-2.4c0-2-2-5-4.4-5Z'))
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(39, 66)
  g.quadraticCurveTo(50, 69, 61, 66)
  g.stroke()
  g.lineWidth = 0.9
  for (let x = 42; x <= 58; x += 4) {
    g.beginPath()
    g.moveTo(x, 63.5)
    g.lineTo(x, 70)
    g.stroke()
  }
  // Forehead flower.
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2
    g.beginPath()
    g.ellipse(50 + Math.cos(a) * 3.6, 28 + Math.sin(a) * 3.6, 2.4, 1.6, a, 0, Math.PI * 2)
    g.stroke()
  }
  // Crossed marigold sprigs under the jaw.
  g.lineWidth = 0.8
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(50 + s * 4, 76)
    g.quadraticCurveTo(50 + s * 16, 80, 50 + s * 26, 72)
    g.stroke()
    for (let k = 0; k < 4; k += 1) {
      g.beginPath()
      g.arc(50 + s * (12 + k * 4.4), 78.5 - k * 1.6, 1.4, 0, Math.PI * 2)
      g.stroke()
    }
  }
  g.restore()
  return canvasTexture(c)
}

/** Title: chrome-sunset capitals in a modern sans, split around the medallion. */
function titleTexture() {
  const W = 2048
  const H = 192
  const { canvas: c, g } = canvas(W, H)
  g.fillStyle = '#000'
  g.fillRect(0, 0, W, H)
  g.font = '700 italic 104px "Jost Variable", Jost, "Helvetica Neue", Arial, sans-serif'
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  const sunset = g.createLinearGradient(0, H * 0.18, 0, H * 0.82)
  sunset.addColorStop(0, '#fff6d8')
  sunset.addColorStop(0.4, '#ffb347')
  sunset.addColorStop(0.72, '#ff2a8a')
  sunset.addColorStop(1, '#b0127a')
  for (const [word, x] of [
    ['ESQUELETO', W * 0.215],
    ['EXPLOSIVO', W * 0.785],
  ] as const) {
    ;(g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '10px'
    g.lineWidth = 5
    g.strokeStyle = '#2a0630'
    g.strokeText(word, x, H / 2 + 4)
    g.fillStyle = sunset
    g.fillText(word, x, H / 2 + 4)
  }
  // Cyan rules above and below, like a light strip.
  g.fillStyle = '#19d3ff'
  for (const y of [16, H - 19]) {
    g.fillRect(40, y, W * 0.5 - 300, 3)
    g.fillRect(W * 0.5 + 260, y, W * 0.5 - 300, 3)
  }
  return canvasTexture(c)
}

/**
 * Marigold light-box pattern (luminance): flowers and a papel-picado lattice.
 * `stretch` is the box's height over the grid's: a taller box takes more rosettes.
 */
function panelTexture(stretch: number) {
  const W = 160
  // Whole 128 px repeats, so a rosette sits the same way at both ends.
  const H = Math.round((1024 * stretch) / 128) * 128
  const { canvas: c, g } = canvas(W, H)
  const glow = g.createLinearGradient(0, 0, W, 0)
  glow.addColorStop(0, '#3a3a3a')
  glow.addColorStop(0.5, '#ffffff')
  glow.addColorStop(1, '#3a3a3a')
  g.fillStyle = glow
  g.fillRect(0, 0, W, H)
  const v = g.createLinearGradient(0, 0, 0, H)
  v.addColorStop(0, 'rgba(0,0,0,0.55)')
  v.addColorStop(0.5, 'rgba(0,0,0,0)')
  v.addColorStop(1, 'rgba(0,0,0,0.55)')
  g.fillStyle = v
  g.fillRect(0, 0, W, H)
  // Etched lattice: dark lines and flower rosettes.
  g.strokeStyle = 'rgba(0,0,0,0.75)'
  g.lineWidth = 4
  const step = 128
  for (let y = 0; y < H + step; y += step) {
    const cx = W / 2
    const cy = y
    g.lineWidth = 3
    for (const [r, n, size] of [
      [36, 14, 11],
      [22, 11, 9],
    ] as const) {
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2 + r
        g.beginPath()
        g.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, size, size * 0.62, a, 0, Math.PI * 2)
        g.stroke()
      }
    }
    g.beginPath()
    g.arc(cx, cy, 9, 0, Math.PI * 2)
    g.fillStyle = 'rgba(0,0,0,0.7)'
    g.fill()
    g.lineWidth = 4
    // Diamonds between rosettes.
    g.beginPath()
    g.moveTo(cx, cy + 52)
    g.lineTo(cx + 20, cy + 64)
    g.lineTo(cx, cy + 76)
    g.lineTo(cx - 20, cy + 64)
    g.closePath()
    g.stroke()
  }
  g.lineWidth = 6
  g.strokeStyle = 'rgba(0,0,0,0.8)'
  g.strokeRect(3, 3, W - 6, H - 6)
  return canvasTexture(c, false)
}

/** The night village seen through the lifted cabinet's window. */
function villageTexture() {
  const H = 1280
  const { canvas: c, g } = canvas(Math.round(H * VILLAGE_ASPECT), H)
  paintVillage(g, c.width, c.height)
  return canvasTexture(c)
}

// ---------------------------------------------------------------------------

/**
 * `lift` raises the pillars and crown and opens the window downwards into a stage
 * for the band, with the multiplier numbers floating in front (no meter band).
 */
export function buildCabinet(bag: DisposeBag, options: { envMap?: import('three').Texture; lift?: number } = {}): Cabinet {
  const lift = options.lift ?? 0
  const gridY = GRID_Y + lift
  const bodyTop = BODY_TOP + lift
  const plateY = PLATE_Y + lift
  const fanY = FAN_Y + lift
  // The window: square over the grid, or reaching down to the band's floor.
  const windowTop = gridY + WINDOW / 2
  const windowH = lift > 0 ? windowTop - STAGE_Y : WINDOW
  const windowY = windowTop - windowH / 2
  const group = new Group()
  group.name = 'cabinet'
  const track = <T extends { dispose(): void }>(x: T) => bag.track(x)

  const lacquer = track(materials.lacquer({ clearcoatRoughness: 0.05, smudge: 0.7, repeat: 2 }))
  const lacquerDeep = track(materials.lacquer({ color: 0x12051f, clearcoatRoughness: 0.08, smudge: 0.5 }))
  const brushed = track(materials.chrome({ roughness: 0.22 }))
  const polished = track(materials.chrome({ roughness: 0.08 }))
  const chrome = track(materials.chrome({ roughness: 0.06 }))
  const matteBlack = track(materials.matte({ color: 0x030303, roughness: 0.9 }))
  const add = (geometry: BufferGeometry, material: Material | Material[], x = 0, y = 0, z = 0, cast = true) => {
    const mesh = new Mesh(track(geometry), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  // --- Body: a deep box whose front face is the dark recess behind the tiles.
  const bodyH = bodyTop - BODY_BOTTOM
  const bodyY = (bodyTop + BODY_BOTTOM) / 2
  add(new RoundedBoxGeometry(BODY_W, bodyH, 0.7, 4, 0.03), lacquer, 0, bodyY, -0.04 - 0.35)
  // Recess back wall (dark lacquer, barely lit).
  const recess = track(materials.lacquer({ color: 0x0a0605, clearcoatRoughness: 0.25, smudge: 0 }))
  const behind = lift > 0 ? track(new MeshBasicMaterial({ map: track(villageTexture()), toneMapped: false })) : recess
  add(new PlaneGeometry(WINDOW, windowH), behind, 0, windowY, -0.039, false)

  // Front slab with the window cut out: the hole's walls form the window tunnel.
  const slabDepth = 0.13
  const slab = new Shape()
  roundedRect(slab, -BODY_W / 2, BODY_BOTTOM - gridY, BODY_W, bodyH, 0.035)
  slab.holes.push(roundedRect(new Path(), -WINDOW / 2, windowY - gridY - windowH / 2, WINDOW, windowH, 0.02) as Path)
  const slabGeometry = new ExtrudeGeometry(slab, {
    depth: slabDepth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 4,
    curveSegments: 8,
  })
  // The window tunnel's walls are matte, so they never mirror the ceiling lights.
  const tunnel = track(materials.matte({ color: 0x020101, roughness: 0.85 }))
  tunnel.envMapIntensity = 0.15
  // envMapIntensity only applies when the material carries its own envMap (else scene.environmentIntensity wins).
  if (options.envMap) tunnel.envMap = options.envMap
  add(slabGeometry, [lacquer, tunnel], 0, gridY, FRONT - slabDepth - 0.012)

  // Chrome bezel around the window: satin outer band, polished inner bead.
  const bezel = new ExtrudeGeometry(frameShape(WINDOW + 0.1, windowH + 0.1, WINDOW, windowH, 0.045, 0.02), {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 4,
    curveSegments: 10,
  })
  // Satin, not brushed: anisotropic streaks along the bottom band read as hot dashes.
  const satin = track(materials.chrome({ roughness: 0.3 }))
  add(bezel, satin, 0, windowY, FRONT)
  const bead = new ExtrudeGeometry(frameShape(WINDOW + 0.012, windowH + 0.012, WINDOW - 0.004, windowH - 0.004, 0.024, 0.02), {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 3,
  })
  add(bead, polished, 0, windowY, FRONT + 0.016)
  // Corner rosettes on the bezel.
  const rosette = new CylinderGeometry(0.022, 0.022, 0.012, 32)
  rosette.rotateX(Math.PI / 2)
  const rosettes = mergeGeometries(
    [-1, 1].flatMap((sx) => [-1, 1].map((sy) => rosette.clone().translate(sx * (WINDOW / 2 + 0.025), sy * (windowH / 2 + 0.025), 0))),
  )!
  rosette.dispose()
  add(rosettes, polished, 0, windowY, FRONT + 0.03)

  // Glass over the grid: only reflections, the tiles stay crisp.
  const glass = new Mesh(track(new PlaneGeometry(WINDOW, windowH)), track(materials.smokedGlass({ opacity: 0.04 })))
  ;(glass.material as MeshPhysicalMaterial).roughness = 0.08
  ;(glass.material as MeshPhysicalMaterial).roughnessMap = null
  glass.position.set(0, windowY, FRONT + 0.005)
  glass.renderOrder = 5
  glass.userData.noContactShadow = true
  group.add(glass)

  // --- Marigold light panels either side of the window, as tall as it is.
  const panelMaterials: MeshStandardMaterial[] = []
  const panelMap = track(panelTexture(windowH / WINDOW))
  const panelX = WINDOW / 2 + 0.05 + (BODY_W / 2 - WINDOW / 2 - 0.05) / 2
  const panelW = BODY_W / 2 - WINDOW / 2 - 0.1
  for (const s of [-1, 1]) {
    const material = track(
      new MeshPhysicalMaterial({
        name: 'marigold-panel',
        color: 0x050302,
        emissive: color(palette.studioMagenta),
        emissiveMap: panelMap,
        emissiveIntensity: 0.62,
        roughness: 0.6,
        clearcoat: 0.5,
        clearcoatRoughness: 0.25,
      }),
    )
    panelMaterials.push(material)
    add(new PlaneGeometry(panelW, windowH), material, s * panelX, windowY, FRONT + 0.001, false)
    const trim = new ExtrudeGeometry(frameShape(panelW + 0.022, windowH + 0.022, panelW, windowH, 0.01, 0.004), {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    })
    add(trim, polished, s * panelX, windowY, FRONT)
  }

  // --- Multiplier meter band (plaques are built by the meter).
  if (lift === 0) {
    const meterBand = new ExtrudeGeometry(frameShape(1.36, 0.13, 1.33, 0.1, 0.02, 0.012), {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    })
    add(meterBand, polished, 0, METER_Y, FRONT)
    add(new PlaneGeometry(1.33, 0.1), lacquerDeep, 0, METER_Y, FRONT + 0.001, false)
  }

  // --- Pillars with marquee bulbs.
  const pillarX = BODY_W / 2 + 0.05
  const pillarH = bodyTop - 0.62
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(0.1, pillarH, 0.16, 3, 0.03), lacquer, s * pillarX, 0.62 + pillarH / 2, FRONT - 0.07)
    add(new RoundedBoxGeometry(0.06, pillarH - 0.06, 0.012, 2, 0.005), lacquerDeep, s * pillarX, 0.62 + pillarH / 2, FRONT + 0.014)
    for (const y of [0.64, bodyTop - 0.02]) add(new RoundedBoxGeometry(0.12, 0.03, 0.18, 2, 0.008), polished, s * pillarX, y, FRONT - 0.07)
  }

  // --- Crown: title plate, sunburst fan, engraved medallion.
  add(new RoundedBoxGeometry(BODY_W + 0.26, 0.2, 0.2, 4, 0.03), lacquer, 0, plateY, FRONT - 0.06)
  for (const dy of [-0.1, 0.1]) add(new RoundedBoxGeometry(BODY_W + 0.27, 0.018, 0.21, 2, 0.006), brushed, 0, plateY + dy, FRONT - 0.06)
  const title = track(titleTexture())
  const titleMaterial = track(
    new MeshPhysicalMaterial({
      color: 0xffffff,
      map: title,
      emissive: 0xffffff,
      emissiveMap: title,
      emissiveIntensity: 1.1,
      metalness: 0.4,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    }),
  )
  add(new PlaneGeometry(BODY_W + 0.18, 0.16), titleMaterial, 0, plateY, FRONT + 0.041, false)

  // Crown fan: a papel-picado pinwheel in fiesta colours, not a synthwave sunset.
  const fanRx = 0.86
  const fanRy = 0.5
  const fanShape = new Shape()
  fanShape.moveTo(-fanRx, 0)
  fanShape.absellipse(0, 0, fanRx, fanRy, Math.PI, 0, true, 0)
  fanShape.lineTo(-fanRx, 0)
  const fan = track(
    new ShaderMaterial({
      name: 'sunburst',
      uniforms: {
        uInner: { value: color(palette.gold, 2.2) },
        uOuter: { value: color(palette.studioViolet, 1.5) },
        uIntensity: { value: 1 },
        uRadii: { value: [fanRx, fanRy] },
      },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uInner; uniform vec3 uOuter; uniform float uIntensity; uniform vec2 uRadii;
        varying vec2 vP;
        void main() {
          float r = length(vP / uRadii);
          float a = atan(vP.y, vP.x);
          // Radial paper fans: gold centre, violet edge, alternating cut wedges.
          vec3 fiesta = mix(uOuter * 1.4, uInner, smoothstep(0.05, 0.95, r));
          float wedge = step(0.5, fract(a / 6.2831853 * 18.0));
          float cut = mix(1.0, 0.22, wedge) * (0.55 + 0.45 * smoothstep(1.02, 0.15, r));
          gl_FragColor = vec4(fiesta * cut * uIntensity, 1.0);
        }`,
    }),
  )
  const fanGroup = new Group()
  fanGroup.position.set(0, fanY, FRONT - 0.12)
  group.add(fanGroup)
  const fanBack = new Mesh(track(new ExtrudeGeometry(fanShape, { depth: 0.02, bevelEnabled: false, curveSegments: 64 })), fan)
  // Just proud of the lacquer shell's face, so the two never z-fight.
  fanBack.position.z = 0.008
  fanGroup.add(fanBack)
  // Lacquer shell behind the sunburst.
  const shellShape = new Shape()
  shellShape.moveTo(-fanRx - 0.06, 0)
  shellShape.absellipse(0, 0, fanRx + 0.06, fanRy + 0.06, Math.PI, 0, true, 0)
  shellShape.lineTo(-fanRx - 0.06, 0)
  const shell = new Mesh(
    track(
      new ExtrudeGeometry(shellShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.012,
        bevelSegments: 4,
        curveSegments: 64,
      }),
    ),
    lacquer,
  )
  shell.position.z = -0.115
  shell.castShadow = true
  fanGroup.add(shell)
  // Chrome rim on the arc.
  const rimShape = new Shape()
  rimShape.absellipse(0, 0, fanRx + 0.05, fanRy + 0.05, Math.PI, 0, true, 0)
  rimShape.absellipse(0, 0, fanRx + 0.01, fanRy + 0.01, 0, Math.PI, false, 0)
  rimShape.closePath()
  const rim = new Mesh(
    track(
      new ExtrudeGeometry(rimShape, {
        depth: 0.02,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.004,
        bevelSegments: 3,
        curveSegments: 72,
      }),
    ),
    polished,
  )
  rim.position.z = 0.012
  fanGroup.add(rim)

  // Medallion: a calavera etched in cyan neon on a dark chrome disc.
  const lines = track(medallionLines())
  const medallionMaterial = track(
    new MeshPhysicalMaterial({
      name: 'medallion',
      color: 0x1a1824,
      metalness: 0.9,
      roughness: 0.28,
      emissive: color(palette.gold),
      emissiveMap: lines,
      emissiveIntensity: 2.4,
      clearcoat: 0.6,
    }),
  )
  if (options.envMap) medallionMaterial.envMap = options.envMap
  const disc = new CylinderGeometry(MEDALLION.r, MEDALLION.r, 0.03, 96, 1)
  disc.rotateX(Math.PI / 2)
  add(disc, [polished, medallionMaterial, polished], 0, MEDALLION.y + lift, FRONT + 0.06)
  add(new TorusGeometry(MEDALLION.r + 0.008, 0.014, 20, 96), polished, 0, MEDALLION.y + lift, FRONT + 0.075)
  add(new TorusGeometry(MEDALLION.r + 0.034, 0.006, 12, 96), brushed, 0, MEDALLION.y + lift, FRONT + 0.06)

  // --- Button deck.
  const deck = new Shape()
  const deckBack = FRONT - 0.06
  deck.moveTo(deckBack, 0.86)
  deck.lineTo(0.47, 0.785)
  deck.quadraticCurveTo(0.5, 0.78, 0.5, 0.75)
  deck.lineTo(0.49, 0.69)
  deck.quadraticCurveTo(0.485, 0.665, 0.455, 0.66)
  deck.lineTo(deckBack, 0.62)
  deck.closePath()
  const deckGeometry = new ExtrudeGeometry(deck, {
    depth: BODY_W + 0.1,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 3,
  })
  deckGeometry.translate(0, 0, -(BODY_W + 0.1) / 2)
  deckGeometry.rotateY(-Math.PI / 2)
  // The deck faces the ceiling; a softer coat keeps it from mirroring the cool rim strip as a blue slab.
  const deckLacquer = track(materials.lacquer({ color: 0x060403, clearcoatRoughness: 0.32 }))
  deckLacquer.envMapIntensity = 0.12
  if (options.envMap) deckLacquer.envMap = options.envMap
  add(deckGeometry, deckLacquer)
  add(new RoundedBoxGeometry(BODY_W + 0.12, 0.014, 0.012, 2, 0.005), polished, 0, 0.765, 0.502)
  // Deck slope for placing buttons.
  const slope = Math.atan2(0.86 - 0.785, 0.47 - deckBack)
  const onDeck = (x: number, depth: number, object: Object3D) => {
    const z = deckBack + depth
    object.position.set(x, 0.86 - (z - deckBack) * Math.tan(slope) + 0.004, z)
    object.rotation.x = slope
    group.add(object)
    return object
  }
  const buttonGlow = track(materials.led({ color: palette.studioCyan, intensity: 1.1 }))
  const buttonCap = new RoundedBoxGeometry(0.15, 0.016, 0.07, 2, 0.008)
  const buttonBezel = new RoundedBoxGeometry(0.17, 0.012, 0.09, 2, 0.006)
  track(buttonCap)
  track(buttonBezel)
  for (const x of [-0.62, -0.42, 0.42, 0.62]) {
    const button = new Group()
    const cap = new Mesh(buttonCap, buttonGlow)
    cap.position.y = 0.008
    button.add(new Mesh(buttonBezel, chrome), cap)
    onDeck(x, 0.2, button)
  }
  const spin = new Group()
  spin.name = 'spin-button'
  spin.userData.pickId = 'spin'
  const spinRing = new Mesh(track(new TorusGeometry(0.085, 0.014, 20, 64)), chrome)
  spinRing.rotation.x = Math.PI / 2
  const spinDome = new Mesh(
    track(new SphereGeometry(0.08, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2.6)),
    track(materials.led({ color: palette.studioMagenta, intensity: 1.6 })),
  )
  spinDome.scale.y = 0.6
  spinDome.position.y = -0.02
  spin.add(spinRing, spinDome)
  onDeck(0, 0.22, spin)

  // --- Base.
  add(new RoundedBoxGeometry(BODY_W + 0.06, 0.58, 0.8, 4, 0.03), lacquer, 0, 0.06 + 0.29, -0.3)
  add(new RoundedBoxGeometry(BODY_W - 0.04, 0.06, 0.7, 2, 0.01), matteBlack, 0, 0.03, -0.3)
  add(new RoundedBoxGeometry(BODY_W + 0.07, 0.02, 0.81, 2, 0.006), brushed, 0, 0.56, -0.3)
  add(new RoundedBoxGeometry(BODY_W + 0.07, 0.014, 0.81, 2, 0.006), brushed, 0, 0.12, -0.3)
  // Base front: a lacquer panel with a small chrome fan (the house motif).
  const smallFan: BufferGeometry[] = []
  for (let i = 0; i < 11; i += 1) {
    const a = (Math.PI * (i + 0.5)) / 11
    const shape = new Shape()
    const r0 = 0.05
    const r1 = i % 2 ? 0.2 : 0.24
    shape.moveTo(Math.cos(a - 0.03) * r0, Math.sin(a - 0.03) * r0)
    shape.lineTo(Math.cos(a - 0.06) * r1, Math.sin(a - 0.06) * r1)
    shape.lineTo(Math.cos(a + 0.06) * r1, Math.sin(a + 0.06) * r1)
    shape.lineTo(Math.cos(a + 0.03) * r0, Math.sin(a + 0.03) * r0)
    shape.closePath()
    smallFan.push(
      new ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.002, bevelSegments: 1 }),
    )
  }
  const smallFanGeometry = mergeGeometries(smallFan)!
  smallFan.forEach((g) => g.dispose())
  add(planarUv(smallFanGeometry, 3), brushed, 0, 0.2, 0.101)

  // Under-glow at the foot (reflects in the floor).
  const footLight = track(
    new GlowTube({
      points: [
        [-BODY_W / 2, 0.012, 0.115],
        [BODY_W / 2, 0.012, 0.115],
      ],
      radius: 0.005,
      color: palette.studioCyan,
      intensity: 2.4,
      segments: 8,
    }),
  )
  group.add(footLight)

  // --- Marquee bulbs: down both pillars and around the sunburst.
  const points: [number, number, number][] = []
  const perPillar = 15
  for (let i = 0; i < perPillar; i += 1) {
    const y = bodyTop - 0.08 - (i / (perPillar - 1)) * (pillarH - 0.18)
    points.push([-pillarX, y, FRONT + 0.03])
  }
  const arc = 25
  for (let i = 0; i < arc; i += 1) {
    const a = Math.PI - (Math.PI * i) / (arc - 1)
    points.push([Math.cos(a) * (fanRx + 0.03), fanY + Math.sin(a) * (fanRy + 0.03), FRONT - 0.07])
  }
  for (let i = perPillar - 1; i >= 0; i -= 1) {
    const y = bodyTop - 0.08 - (i / (perPillar - 1)) * (pillarH - 0.18)
    points.push([pillarX, y, FRONT + 0.03])
  }
  const bulbs = track(
    new MarqueeBulbs({ points, radius: 0.014, color: palette.studioCyan, intensity: 2.6, chasePeriod: 6, chaseHz: 0.5, floor: 0.35 }),
  )
  group.add(bulbs)

  return {
    group,
    bulbs,
    panelMaterials,
    fan,
    spin,
    footLight,
    gridY,
    frame: { top: fanY + fanRy + 0.08, bottom: 0.62, width: BODY_W + 0.3 },
  }
}

// ---------------------------------------------------------------------------
// Multiplier meter: big outlined numbers in front of the barrels.

export interface Meter {
  group: Group
  /** Continuous position on the ladder (tween it). */
  level: number
  setLadder(ladder: readonly number[]): void
  update(): void
}

export function buildMeter(bag: DisposeBag, maxSteps: number, labels: readonly number[]): Meter {
  const group = new Group()
  group.position.set(0, METER_Y + 0.012, FRONT + 0.075)
  // Label atlas: one cell per distinct value. Red is the lettering, green its outline.
  const cellW = 200
  const cellH = 128
  const { canvas: c, g } = canvas(cellW * labels.length, cellH)
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  labels.forEach((value, i) => {
    const text = `×${value}`
    g.font = `italic 800 ${text.length > 3 ? 72 : 92}px "Jost Variable", "Inter", system-ui, sans-serif`
    const x = i * cellW + cellW / 2
    g.strokeStyle = '#00ff00'
    g.lineWidth = 18
    g.strokeText(text, x, cellH / 2 + 4)
    g.fillStyle = '#ff0000'
    g.fillText(text, x, cellH / 2 + 4)
  })
  const atlas = bag.track(canvasTexture(c, false))
  const plaqueW = 0.15
  const plaqueH = (plaqueW * cellH) / cellW
  const geometry = bag.track(new PlaneGeometry(plaqueW, plaqueH))
  const aIndex = new InstancedBufferAttribute(new Float32Array(maxSteps), 1)
  const aLabel = new InstancedBufferAttribute(new Float32Array(maxSteps), 1)
  geometry.setAttribute('aIndex', aIndex)
  geometry.setAttribute('aLabel', aLabel)
  const uniforms = {
    uLevel: { value: 0 },
    uAtlas: { value: atlas },
    uCells: { value: labels.length },
    uHot: { value: color(palette.ivory, 1.15) },
    uFill: { value: color(palette.studioCyan, 0.8) },
    uEdge: { value: color(0x0a2a9a) },
    uHotEdge: { value: color(palette.studioCyan, 1.5) },
  }
  const material = bag.track(
    new ShaderMaterial({
      name: 'meter-numbers',
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aIndex; attribute float aLabel;
        uniform float uCells; uniform float uLevel;
        varying vec2 vUv; varying float vLit; varying float vPast;
        void main() {
          vUv = vec2((uv.x + aLabel) / uCells, uv.y);
          vLit = 1.0 - smoothstep(0.0, 0.7, abs(aIndex - uLevel));
          vPast = step(aIndex, uLevel - 0.5);
          // The live number swells and comes forward.
          vec3 p = vec3(position.xy * (1.0 + vLit * 0.55), position.z + vLit * 0.004);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas; uniform vec3 uHot; uniform vec3 uFill; uniform vec3 uEdge; uniform vec3 uHotEdge;
        varying vec2 vUv; varying float vLit; varying float vPast;
        void main() {
          vec2 ink = texture2D(uAtlas, vUv).rg;
          float alpha = clamp(ink.r + ink.g, 0.0, 1.0);
          if (alpha < 0.02) discard;
          vec3 fill = mix(uFill * (0.55 + vPast * 0.35), uHot, vLit);
          vec3 edge = mix(uEdge, uHotEdge, vLit);
          gl_FragColor = vec4((fill * ink.r + edge * ink.g) / max(ink.r + ink.g, 0.001), alpha);
        }`,
    }),
  )
  const plaques = new InstancedMesh(geometry, material, maxSteps)
  plaques.userData.noContactShadow = true
  // Over the window glass.
  plaques.renderOrder = 6
  group.add(plaques)
  const m = new Matrix4()

  const meter: Meter = {
    group,
    level: 0,
    setLadder(ladder) {
      const n = Math.min(maxSteps, ladder.length)
      // The ladder always spans the window; a longer one packs tighter and smaller.
      const step = Math.min(0.17, 1.0 / n)
      const scale = Math.min(1, step / (plaqueW * (n > 7 ? 0.99 : 0.88)))
      for (let i = 0; i < n; i += 1) {
        m.makeScale(scale, scale, 1).setPosition((i - (n - 1) / 2) * step, 0, i * 0.0002)
        plaques.setMatrixAt(i, m)
        aIndex.setX(i, i)
        aLabel.setX(i, Math.max(0, labels.indexOf(ladder[i]!)))
      }
      plaques.count = n
      plaques.instanceMatrix.needsUpdate = true
      aIndex.needsUpdate = true
      aLabel.needsUpdate = true
    },
    update() {
      uniforms.uLevel.value = meter.level
    },
  }
  return meter
}
