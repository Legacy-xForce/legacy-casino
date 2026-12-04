/**
 * The Cash Hunt bonus room: a wall of 108 instanced tiles that deal in, shuffle,
 * take your pick and flip to their values. Three draws for the tiles (bodies,
 * backs, values); values come from one atlas painted when the wall is revealed.
 */
import {
  BoxGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Texture,
} from 'three'
import { CASH_HUNT_COLUMNS, CASH_HUNT_ROWS } from '@/shared/crazytime/config'
import type { DisposeBag } from '@/three/core'
import { materials, palette } from '@/three/look'
import { canvasTexture, css, fan, paintOnce, SANS_FONT, type Ctx } from '@/three/kit/canvas'
import { atlasCells, PITCH, shuffleOrder, shufflePosition, TILE, TILE_COUNT, tileTurn } from './cashHuntMotion'
import type { BonusRoom } from './types'

const WALL_Y = 2.05
const DEPTH = 0.05
const WALL_W = CASH_HUNT_COLUMNS * PITCH
const WALL_H = CASH_HUNT_ROWS * PITCH
const ATLAS = 8
const CELL = 128

/** The same value colours as the flat board. */
function valueColor(value: number) {
  if (value >= 100) return palette.gold
  if (value >= 50) return palette.studioMagenta
  if (value >= 25) return palette.amethyst
  if (value >= 15) return palette.sapphire
  return 0x4a5578
}

function paintValues(g: Ctx, values: readonly number[]) {
  values.forEach((value, i) => {
    const x = (i % ATLAS) * CELL
    const y = Math.floor(i / ATLAS) * CELL
    g.fillStyle = css(valueColor(value))
    g.fillRect(x, y, CELL, CELL)
    g.strokeStyle = css(palette.ivory, 0.7)
    g.lineWidth = 6
    g.strokeRect(x + 8, y + 8, CELL - 16, CELL - 16)
    const label = `${value}×`
    g.fillStyle = value >= 100 ? '#1a0a00' : css(palette.ivory)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${label.length > 3 ? 42 : 56}px ${SANS_FONT}`
    g.fillText(label, x + CELL / 2, y + CELL / 2 + 4)
  })
}

function paintBack() {
  return paintOnce('ct-hunt-back', CELL, CELL, (g, w) => {
    const fill = g.createLinearGradient(0, 0, w, w)
    fill.addColorStop(0, '#123a6a')
    fill.addColorStop(1, '#2a0e4a')
    g.fillStyle = fill
    g.fillRect(0, 0, w, w)
    g.strokeStyle = css(palette.studioCyan, 0.8)
    g.lineWidth = 6
    g.strokeRect(8, 8, w - 16, w - 16)
    fan(g, w / 2, w * 0.68, w * 0.3, css(palette.studioCyan, 0.9), { rays: 9, line: 4 })
  })
}

export function buildCashHuntRoom(bag: DisposeBag, options: { envMap: Texture }): BonusRoom {
  const group = new Group()
  group.name = 'cash-hunt-room'

  const lacquer = bag.track(materials.lacquer())
  const body = bag.track(materials.lacquer({ color: 0x1a1030 }))
  body.envMap = options.envMap

  // The wall behind, framed in two tubes of light.
  const plate = new Mesh(bag.track(new BoxGeometry(WALL_W + 0.16, WALL_H + 0.16, 0.08)), lacquer)
  plate.position.set(0, WALL_Y, -0.22)
  group.add(plate)
  const frame = bag.track(materials.led({ color: palette.studioCyan, intensity: 3 }))
  const across = bag.track(new BoxGeometry(WALL_W + 0.2, 0.025, 0.03))
  const down = bag.track(new BoxGeometry(0.025, WALL_H + 0.2, 0.03))
  for (const sign of [-1, 1]) {
    const bar = new Mesh(across, frame)
    bar.position.set(0, WALL_Y + sign * (WALL_H / 2 + 0.09), -0.16)
    const post = new Mesh(down, frame)
    post.position.set(sign * (WALL_W / 2 + 0.09), WALL_Y, -0.16)
    group.add(bar, post)
  }

  const tiles = new InstancedMesh(bag.track(new BoxGeometry(TILE, TILE, DEPTH)), body, TILE_COUNT)
  const facePlane = new PlaneGeometry(TILE * 0.96, TILE * 0.96)
  const backGeometry = bag.track(facePlane.clone())
  const valueGeometry = bag.track(facePlane)
  const cells = new InstancedBufferAttribute(new Float32Array(TILE_COUNT), 1)
  valueGeometry.setAttribute('cell', cells)

  const backMap = bag.track(canvasTexture(paintBack()))
  const backs = new InstancedMesh(backGeometry, bag.track(new MeshBasicMaterial({ map: backMap })), TILE_COUNT)

  const atlas = document.createElement('canvas')
  atlas.width = atlas.height = ATLAS * CELL
  const atlasMap = bag.track(canvasTexture(atlas))
  const valueMaterial = bag.track(new MeshBasicMaterial({ map: atlasMap }))
  // Each instance reads its own cell of the atlas.
  valueMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float cell;').replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
        vMapUv = (vMapUv + vec2(mod(cell, ${ATLAS}.0), ${ATLAS - 1}.0 - floor(cell / ${ATLAS}.0))) / ${ATLAS}.0;`,
    )
  }
  valueMaterial.customProgramCacheKey = () => 'ct-hunt-values'
  const faces = new InstancedMesh(valueGeometry, valueMaterial, TILE_COUNT)
  for (const mesh of [tiles, backs, faces]) {
    mesh.frustumCulled = false
    group.add(mesh)
  }

  // A gold frame that marks your tile, before and after the flip.
  const marker = new Group()
  const gilt = bag.track(materials.led({ color: palette.gold, intensity: 2.4 }))
  const edge = bag.track(new BoxGeometry(TILE + 0.03, 0.022, 0.02))
  for (const [x, y, upright] of [
    [0, 1, false],
    [0, -1, false],
    [1, 0, true],
    [-1, 0, true],
  ] as const) {
    const bar = new Mesh(edge, gilt)
    bar.position.set((x * (TILE + 0.008)) / 2, (y * (TILE + 0.008)) / 2, 0)
    if (upright) bar.rotation.z = Math.PI / 2
    marker.add(bar)
  }
  group.add(marker)

  const state = { deal: 1, shuffle: 1, flip: 0, focus: 0 }
  let order = shuffleOrder('wall')
  /** Your tile: picked during the window, spotlit after the flip. */
  let yours: number | null = null
  let revealed: { roundId: string; yours: number | null } | null = null

  const place = new Matrix4()
  const turn = new Matrix4()
  const out = new Matrix4()
  // The back sits on the front of the tile; the value on its other side, upright after the turn.
  const backLocal = new Matrix4().makeTranslation(0, 0, DEPTH / 2 + 0.002)
  const faceLocal = new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -DEPTH / 2 - 0.002)
  const tint = new Color()
  let drawn = ''

  function update() {
    const key = `${state.deal}|${state.shuffle}|${state.flip}|${state.focus}|${yours}`
    if (key === drawn) return
    drawn = key
    for (let i = 0; i < TILE_COUNT; i += 1) {
      const [x, y, z] = shufflePosition(i, order[i]!, state.shuffle)
      const mine = i === yours
      const spot = mine ? state.focus : 0
      const row = Math.floor(i / CASH_HUNT_COLUMNS) / CASH_HUNT_ROWS
      const dealt = Math.min(1, Math.max(0, state.deal * 1.6 - row * 0.6))
      const picked = mine && state.flip === 0
      const scale = dealt * (1 + spot * 0.45) * (picked ? 1.08 : 1)
      place.makeTranslation(x, WALL_Y + y, z + spot * 0.2 + (picked ? 0.04 : 0))
      turn.makeRotationY(tileTurn(i, state.flip)).scale(new Vector3(scale, scale, scale))
      place.multiply(turn)
      tiles.setMatrixAt(i, place)
      backs.setMatrixAt(i, out.multiplyMatrices(place, backLocal))
      faces.setMatrixAt(i, out.multiplyMatrices(place, faceLocal))
      backs.setColorAt(i, tint.setScalar(picked ? 1.6 : 1))
      faces.setColorAt(i, tint.setScalar(mine ? 1 : 0.92 - state.focus * (yours === null ? 0 : 0.68)))
    }
    marker.visible = yours !== null
    if (yours !== null) {
      const [x, y, z] = shufflePosition(yours, order[yours]!, state.shuffle)
      marker.position.set(x, WALL_Y + y, z + state.focus * 0.24 + 0.09)
      marker.scale.setScalar(1.08 + state.focus * 0.4)
    }
    for (const mesh of [tiles, backs, faces]) mesh.instanceMatrix.needsUpdate = true
    backs.instanceColor!.needsUpdate = true
    faces.instanceColor!.needsUpdate = true
  }

  function paintWall(values: readonly number[]) {
    const found = atlasCells(values)
    const g = atlas.getContext('2d')!
    g.clearRect(0, 0, atlas.width, atlas.height)
    paintValues(g, found.values)
    atlasMap.needsUpdate = true
    cells.set(found.cells)
    cells.needsUpdate = true
  }
  update()

  return {
    group,
    steady: true,
    enter(tl, at, roundId) {
      order = shuffleOrder(roundId)
      yours = null
      Object.assign(state, { deal: 0, shuffle: 0, flip: 0, focus: 0 })
      tl.fromTo(state, { deal: 0 }, { deal: 1, duration: 0.5, ease: 'none', immediateRender: false }, at)
      tl.fromTo(state, { shuffle: 0 }, { shuffle: 1, duration: 1.3, ease: 'power1.inOut', immediateRender: false }, at + 0.5)
    },
    play(tl, event) {
      if (event.type === 'bonus-pick') {
        Object.assign(state, { deal: 1, shuffle: 1, flip: 0, focus: 0 })
        yours = null
      } else if (event.type === 'cash-hunt-reveal') {
        paintWall(event.tiles)
        yours = event.yourTile
        revealed = { roundId: event.roundId, yours: event.yourTile }
        tl.fromTo(state, { deal: 1, shuffle: 1, flip: 0, focus: 0 }, { flip: 1, duration: 1.7, ease: 'none' }, 0.2)
        tl.fromTo(state, { focus: 0 }, { focus: 1, duration: 0.5, ease: 'back.out(1.6)', immediateRender: false }, 2.1)
        tl.to({}, { duration: 0.01 }, 3.4)
      }
    },
    sync(snapshot) {
      const outcome = snapshot.bonus?.kind === 'CASH_HUNT' ? snapshot.bonus : null
      const selected = typeof snapshot.pick?.selection === 'number' ? snapshot.pick.selection : null
      if (outcome) paintWall(outcome.tiles)
      // A tile drawn for you is only named by the reveal event; keep it lit.
      yours = selected ?? (outcome && revealed?.roundId === snapshot.round?.roundId ? (revealed?.yours ?? null) : null)
      Object.assign(state, { deal: 1, shuffle: 1, flip: outcome ? 1 : 0, focus: outcome ? 1 : 0 })
      drawn = ''
    },
    setPortrait() {},
    bounds: () => ({ width: WALL_W + 0.3, bottom: WALL_Y - WALL_H / 2 - 0.8, top: WALL_Y + WALL_H / 2 + 0.16 }),
    anchors: () => [
      { id: 'tiles:tl', position: new Vector3(-WALL_W / 2, WALL_Y + WALL_H / 2, DEPTH / 2) },
      { id: 'tiles:br', position: new Vector3(WALL_W / 2, WALL_Y - WALL_H / 2, DEPTH / 2) },
    ],
    update,
  }
}
