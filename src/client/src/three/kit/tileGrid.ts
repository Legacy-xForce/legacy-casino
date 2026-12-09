/**
 * Tile grid kit: a cluster/cascade board of bevelled tiles in two instanced draw
 * calls (lacquer bodies + atlas faces), or one when no body material is given and
 * the faces are cut out of a transparent atlas. Game-agnostic: the scene owns the
 * rules and timelines; this owns the meshes.
 *
 *   const grid = new TileGrid({ columns: 5, rows: 5, pitch: 0.2, atlas })
 *   const tile = grid.spawn(cell, col, row)       // a plain object gsap can tween
 *   gsap.to(tile, { y: grid.rowY(3), glow: 1 })
 *   update() { grid.update() }                    // writes matrices + attributes
 *
 * Tiles are positioned in the grid's local space; row 0 is the TOP row. Anything
 * outside `clipTop`/`clipBottom` (local y) is not drawn, so tiles can fall in from
 * above the window and out below it.
 */
import {
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export interface TileAtlas {
  map: Texture
  normalMap?: Texture
  emissiveMap?: Texture
  columns: number
  rows: number
}

export interface TileGridOptions {
  columns: number
  rows: number
  /** Centre-to-centre spacing (world units). */
  pitch: number
  /** Tile edge length; defaults to 92% of the pitch. */
  size?: number
  depth?: number
  /** Most tiles alive at once (falling-out plus falling-in). */
  capacity?: number
  atlas: TileAtlas
  /**
   * Body material (gets patched for clipping and dimming). Without one the faces
   * stand free: cut out by the atlas alpha, lower rows overlapping upper ones.
   */
  body?: MeshPhysicalMaterial
  /** Strength of the face's own glow (emissive map). */
  selfLit?: number
}

/** One tile. Every field is a plain number so gsap can tween (and seek) it. */
export interface Tile {
  cell: number
  col: number
  row: number
  x: number
  y: number
  z: number
  scale: number
  /** Landing squash: 0 = none, 0.15 = flattened. */
  squash: number
  /** Rotation about the view axis and the horizontal axis (radians). */
  spin: number
  tilt: number
  /** Win highlight 0..1 (emissive boost). */
  glow: number
  /** White-gold flash 0..1 (explosion, wild creation). */
  flash: number
  /** Darken 0..1 (non-winning tiles while a cluster shows). */
  dim: number
  visible: boolean
}

const FACE_UNIFORMS = ['uClipTop', 'uClipBottom', 'uSelfLit', 'uGlowColor'] as const

export class TileGrid extends Group {
  readonly columns: number
  readonly rows: number
  readonly pitch: number
  readonly size: number
  readonly depth: number
  readonly capacity: number
  readonly tiles: Tile[] = []
  private readonly bodies: InstancedMesh | null = null
  private readonly faces: InstancedMesh
  private readonly faceMaterial: MeshPhysicalMaterial
  private readonly aCell: InstancedBufferAttribute
  private readonly aFx: InstancedBufferAttribute
  private readonly aBodyFx: InstancedBufferAttribute
  private readonly cutout: boolean
  private readonly uniforms = {
    uClipTop: { value: 10 },
    uClipBottom: { value: -10 },
    uSelfLit: { value: 1 },
    uGlowColor: { value: new Vector3(1.0, 0.62, 0.22) },
  }

  constructor(options: TileGridOptions) {
    super()
    this.name = 'tile-grid'
    this.columns = options.columns
    this.rows = options.rows
    this.pitch = options.pitch
    this.size = options.size ?? options.pitch * 0.92
    this.depth = options.depth ?? this.size * 0.26
    this.capacity = options.capacity ?? options.columns * options.rows * 2 + 10
    this.uniforms.uSelfLit.value = options.selfLit ?? 1
    this.uniforms.uClipTop.value = this.gridHeight / 2 + this.pitch * 0.02
    this.uniforms.uClipBottom.value = -this.gridHeight / 2 - this.pitch * 0.02

    const { atlas, body } = options
    this.cutout = !body
    const faceSize = this.cutout ? this.size : this.size * 0.9
    const faceGeometry = new PlaneGeometry(faceSize, faceSize)
    if (!this.cutout) faceGeometry.translate(0, 0, this.depth / 2 + 0.0008)

    this.aCell = new InstancedBufferAttribute(new Float32Array(this.capacity), 1)
    this.aFx = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3)
    this.aBodyFx = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3)
    faceGeometry.setAttribute('aCell', this.aCell)
    faceGeometry.setAttribute('aFx', this.aFx)

    this.faceMaterial = new MeshPhysicalMaterial({
      name: 'tile-face',
      map: atlas.map,
      normalMap: atlas.normalMap ?? null,
      emissiveMap: atlas.emissiveMap ?? null,
      emissive: atlas.emissiveMap ? 0xffffff : 0x000000,
      emissiveIntensity: 1,
      roughness: 0.38,
      metalness: 0,
      clearcoat: this.cutout ? 0.5 : 1,
      clearcoatRoughness: 0.12,
      specularIntensity: this.cutout ? 0.2 : 0.4,
      alphaTest: this.cutout ? 0.5 : 0,
    })
    this.patch(this.faceMaterial, true, atlas.columns, atlas.rows)
    this.faces = new InstancedMesh(faceGeometry, this.faceMaterial, this.capacity)

    if (body) {
      const bodyGeometry = new RoundedBoxGeometry(this.size, this.size, this.depth, 3, this.size * 0.1)
      bodyGeometry.setAttribute('aFx', this.aBodyFx)
      this.patch(body, false, 1, 1)
      this.bodies = new InstancedMesh(bodyGeometry, body, this.capacity)
    }
    for (const mesh of [this.bodies, this.faces]) {
      if (!mesh) continue
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.userData.noContactShadow = true
      this.add(mesh)
    }
    this.faces.renderOrder = 1
  }

  get gridWidth(): number {
    return this.columns * this.pitch
  }

  get gridHeight(): number {
    return this.rows * this.pitch
  }

  colX(col: number): number {
    return (col - (this.columns - 1) / 2) * this.pitch
  }

  /** Row 0 is the top; negative rows are stacked above the window. */
  rowY(row: number): number {
    return ((this.rows - 1) / 2 - row) * this.pitch
  }

  set clipTop(value: number) {
    this.uniforms.uClipTop.value = value
  }

  set clipBottom(value: number) {
    this.uniforms.uClipBottom.value = value
  }

  set selfLit(value: number) {
    this.uniforms.uSelfLit.value = value
  }

  get selfLit(): number {
    return this.uniforms.uSelfLit.value
  }

  /** Glow colour as linear RGB. */
  setGlowColor(r: number, g: number, b: number): void {
    this.uniforms.uGlowColor.value.set(r, g, b)
  }

  spawn(cell: number, col: number, row: number): Tile {
    const tile: Tile = {
      cell,
      col,
      row,
      x: this.colX(col),
      y: this.rowY(row),
      z: 0,
      scale: 1,
      squash: 0,
      spin: 0,
      tilt: 0,
      glow: 0,
      flash: 0,
      dim: 0,
      visible: true,
    }
    if (this.tiles.length < this.capacity) this.tiles.push(tile)
    return tile
  }

  clearTiles(): void {
    this.tiles.length = 0
  }

  private readonly m = new Matrix4()
  private readonly q = new Quaternion()
  private readonly p = new Vector3()
  private readonly s = new Vector3()
  private readonly euler = new Euler()

  /** Write every tile into the instance buffers. Call once per rendered frame. */
  update(): void {
    let n = 0
    const cells = this.aCell.array as Float32Array
    const fx = this.aFx.array as Float32Array
    const bodyFx = this.aBodyFx.array as Float32Array
    for (const tile of this.tiles) {
      if (!tile.visible || tile.scale <= 0.001) continue
      // Free-standing faces overlap their neighbours: the lower one sits in front.
      const layer = this.cutout ? -tile.y * 0.006 : 0
      this.p.set(tile.x, tile.y - tile.squash * this.size * 0.5 * tile.scale, tile.z + layer)
      this.q.setFromEuler(this.euler.set(tile.tilt, 0, tile.spin))
      this.s.set(tile.scale * (1 + tile.squash * 0.6), tile.scale * (1 - tile.squash), tile.scale)
      this.m.compose(this.p, this.q, this.s)
      this.bodies?.setMatrixAt(n, this.m)
      this.faces.setMatrixAt(n, this.m)
      cells[n] = tile.cell
      fx[n * 3] = tile.glow
      fx[n * 3 + 1] = tile.flash
      fx[n * 3 + 2] = tile.dim
      bodyFx[n * 3] = tile.glow
      bodyFx[n * 3 + 1] = tile.flash
      bodyFx[n * 3 + 2] = tile.dim
      n += 1
    }
    if (this.bodies) {
      this.bodies.count = n
      this.bodies.instanceMatrix.needsUpdate = true
    }
    this.faces.count = n
    this.faces.instanceMatrix.needsUpdate = true
    this.aCell.needsUpdate = true
    this.aFx.needsUpdate = true
    this.aBodyFx.needsUpdate = true
  }

  private patch(material: MeshPhysicalMaterial, face: boolean, columns: number, rows: number): void {
    const uniforms = this.uniforms
    material.onBeforeCompile = (shader) => {
      for (const name of FACE_UNIFORMS) shader.uniforms[name] = uniforms[name]
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec3 aFx;
          ${face ? 'attribute float aCell;' : ''}
          varying vec3 vFx;
          varying float vLocalY;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vFx = aFx;
          vLocalY = (instanceMatrix * vec4(transformed, 1.0)).y;`,
        )
      if (face) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vec2 atlasUv = (uv + vec2(mod(aCell, ${columns.toFixed(1)}), ${(rows - 1).toFixed(1)} - floor(aCell / ${columns.toFixed(1)}))) / vec2(${columns.toFixed(1)}, ${rows.toFixed(1)});
          #ifdef USE_MAP
            vMapUv = atlasUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = atlasUv;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = atlasUv;
          #endif`,
        )
      }
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uClipTop;
          uniform float uClipBottom;
          uniform float uSelfLit;
          uniform vec3 uGlowColor;
          varying vec3 vFx;
          varying float vLocalY;`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          if (vLocalY > uClipTop || vLocalY < uClipBottom) discard;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          face
            ? `#include <emissivemap_fragment>
          totalEmissiveRadiance *= uSelfLit * (1.0 + vFx.x * 3.5) * (1.0 - vFx.z * 0.85);
          totalEmissiveRadiance += diffuseColor.rgb * vFx.x * 0.35;`
            : `#include <emissivemap_fragment>
          totalEmissiveRadiance += uGlowColor * vFx.x * 0.6;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= 1.0 - vFx.z * 0.72;
          // Flash brightens the tile and adds glow, but the symbol stays legible (no blank white slab).
          outgoingLight = outgoingLight * (1.0 + vFx.y * 1.5) + uGlowColor * 0.9 * vFx.y;
          #include <opaque_fragment>`,
        )
    }
    material.customProgramCacheKey = () => `tile-grid-${face ? `face-${columns}x${rows}` : 'body'}`
    material.needsUpdate = true
  }

  dispose(): void {
    this.bodies?.geometry.dispose()
    this.faces.geometry.dispose()
    this.faceMaterial.dispose()
    this.bodies?.dispose()
    this.faces.dispose()
    // The body material and atlas textures belong to the caller.
  }
}
