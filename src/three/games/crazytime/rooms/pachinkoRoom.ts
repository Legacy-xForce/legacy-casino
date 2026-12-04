/**
 * The Pachinko bonus room: a lit peg wall over sixteen buckets. The ball falls
 * into the bucket the round chose; DOUBLE repaints the buckets for the next drop.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  SphereGeometry,
  MeshBasicMaterial,
  type Texture,
} from 'three'
import { PACHINKO_BOARD, type PachinkoPocket } from '@/shared/crazytime/config'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, css, paintOnce, SANS_FONT } from '@/three/kit/canvas'
import { ballAt, BUCKETS, dropPath, PEG_ROWS } from './pachinkoMotion'
import type { BonusRoom } from './types'

const COL = 0.235
const WALL_W = BUCKETS * COL
const RELEASE_Y = 3.27
const FIRST_ROW_Y = 3.04
const ROW_STEP = 0.158
const BUCKET_H = 0.36
const BUCKET_Y = 0.9
const REST_Y = BUCKET_Y + BUCKET_H / 2 + 0.075
const BALL_R = 0.072

const columnX = (column: number) => (column - (BUCKETS - 1) / 2) * COL
const rowY = (row: number) => FIRST_ROW_Y - row * ROW_STEP
/** Height at `depth` bounces: release, each row, then the bucket. */
function depthY(depth: number) {
  const ys = (i: number) => (i <= 0 ? RELEASE_Y : i > PEG_ROWS ? REST_Y : rowY(i - 1))
  const i = Math.min(PEG_ROWS, Math.floor(depth))
  return ys(i) + (ys(i + 1) - ys(i)) * (depth - i)
}

function bucketStyle(value: PachinkoPocket): [number, string] {
  if (value === 'DOUBLE') return [palette.lose, '×2']
  if (value === 'BONUS') return [palette.win, '+1']
  const fill =
    value >= 100
      ? palette.gold
      : value >= 50
        ? palette.studioMagenta
        : value >= 25
          ? palette.amethyst
          : value >= 10
            ? palette.sapphire
            : 0x3a4468
  return [fill, String(value)]
}

function paintBuckets(board: readonly PachinkoPocket[]) {
  return paintOnce(`ct-pachinko:${board.join(',')}`, 128 * BUCKETS, 196, (g, w, h) => {
    const cell = w / board.length
    board.forEach((value, i) => {
      const [fill, label] = bucketStyle(value)
      g.fillStyle = css(fill)
      g.fillRect(i * cell + 5, 0, cell - 10, h)
      g.fillStyle = fill === palette.gold || fill === palette.win ? '#10040c' : css(palette.ivory)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `700 ${label.length > 4 ? 34 : label.length > 3 ? 44 : label.length > 2 ? 56 : 72}px ${SANS_FONT}`
      g.fillText(label, i * cell + cell / 2, h / 2)
    })
  })
}

export function buildPachinkoRoom(bag: DisposeBag, options: { envMap: Texture }): BonusRoom {
  const group = new Group()
  group.name = 'pachinko-room'

  const lacquer = bag.track(materials.lacquer())
  const chrome = bag.track(materials.chrome({ roughness: 0.12 }))
  chrome.envMap = options.envMap
  chrome.envMapIntensity = 1.6

  const height = RELEASE_Y + 0.14 - (BUCKET_Y - BUCKET_H / 2 - 0.06)
  const centre = RELEASE_Y + 0.14 - height / 2
  const plate = new Mesh(bag.track(new BoxGeometry(WALL_W + 0.14, height, 0.08)), lacquer)
  plate.position.set(0, centre, -0.12)
  group.add(plate)
  const frame = bag.track(materials.led({ color: palette.studioMagenta, intensity: 3 }))
  const across = bag.track(new BoxGeometry(WALL_W + 0.18, 0.025, 0.03))
  const down = bag.track(new BoxGeometry(0.025, height + 0.04, 0.03))
  for (const sign of [-1, 1]) {
    const bar = new Mesh(across, frame)
    bar.position.set(0, centre + sign * (height / 2 + 0.01), -0.06)
    const post = new Mesh(down, frame)
    post.position.set(sign * (WALL_W / 2 + 0.08), centre, -0.06)
    group.add(bar, post)
  }

  // Pegs: even rows stand between whole columns, odd rows on them.
  const spots: { row: number; column: number }[] = []
  for (let row = 0; row < PEG_ROWS; row += 1) {
    const first = row % 2 === 0 ? 0.5 : 0
    for (let column = first; column <= BUCKETS - 1 - first; column += 1) spots.push({ row, column })
  }
  const pegGeometry = bag.track(new CylinderGeometry(0.021, 0.027, 0.13, 10))
  pegGeometry.rotateX(Math.PI / 2)
  const pegs = new InstancedMesh(pegGeometry, bag.track(new MeshBasicMaterial({ color: 0xffffff })), spots.length)
  const m = new Matrix4()
  spots.forEach((spot, i) => pegs.setMatrixAt(i, m.makeTranslation(columnX(spot.column), rowY(spot.row), 0)))
  const dim = color(palette.studioCyan, 0.75)
  const struck = color(palette.gold, 5)
  spots.forEach((_, i) => pegs.setColorAt(i, dim))
  group.add(pegs)

  const walls = new InstancedMesh(bag.track(new BoxGeometry(0.014, BUCKET_H + 0.09, 0.16)), chrome, BUCKETS + 1)
  for (let i = 0; i <= BUCKETS; i += 1) walls.setMatrixAt(i, m.makeTranslation(columnX(i - 0.5), BUCKET_Y + 0.045, 0))
  group.add(walls)

  /** A strip of bucket faces; two of them, so a drop can swap boards mid-timeline. */
  const strip = bag.track(new PlaneGeometry(WALL_W, BUCKET_H))
  function bucketRow() {
    const map = bag.track(canvasTexture(paintBuckets(PACHINKO_BOARD)))
    const mesh = new Mesh(strip, bag.track(new MeshBasicMaterial({ map })))
    mesh.position.set(0, BUCKET_Y, -0.05)
    group.add(mesh)
    return {
      mesh,
      paint(board: readonly PachinkoPocket[]) {
        const canvas = paintBuckets(board)
        if (map.image === canvas) return
        map.image = canvas
        map.needsUpdate = true
      },
    }
  }
  const before = bucketRow()
  const after = bucketRow()

  const ball = new Mesh(bag.track(new SphereGeometry(BALL_R, 32, 20)), bag.track(materials.polishedBrass({ roughness: 0.12 })))
  const skin = ball.material
  skin.envMap = options.envMap
  skin.emissive = color(palette.gold)
  skin.emissiveIntensity = 0.7
  group.add(ball)

  // The mouth of the winning bucket.
  const mouth = new Group()
  const gilt = bag.track(materials.led({ color: palette.gold, intensity: 3.2 }))
  const lip = bag.track(new BoxGeometry(COL, 0.022, 0.03))
  const side = bag.track(new BoxGeometry(0.022, BUCKET_H, 0.03))
  for (const sign of [-1, 1]) {
    const top = new Mesh(lip, gilt)
    top.position.y = (sign * BUCKET_H) / 2
    const edge = new Mesh(side, gilt)
    edge.position.x = (sign * COL) / 2
    mouth.add(top, edge)
  }
  group.add(mouth)

  const state = { show: 0, fall: 0, win: 0, swap: 0 }
  let path: number[] | null = null
  let lit = -1

  function update() {
    ball.visible = !!path && state.show > 0.01
    let hit = -1
    if (path) {
      const at = ballAt(path, state.fall)
      ball.position.set(columnX(at.column), depthY(at.depth) + at.hop * 0.045, 0.05)
      ball.scale.setScalar(state.show)
      ball.rotation.z = -at.column * 3
      // The peg under the last bounce flashes.
      const row = Math.round(at.depth) - 1
      if (state.fall < 1 && row >= 0 && row < PEG_ROWS && at.hop < 0.8) {
        const column = path[row + 1]!
        hit = spots.findIndex((spot) => spot.row === row && Math.abs(spot.column - column) <= 0.51)
      }
      mouth.position.set(columnX(path.at(-1)!), BUCKET_Y, 0.02)
    }
    if (hit !== lit) {
      if (lit >= 0) pegs.setColorAt(lit, dim)
      if (hit >= 0) pegs.setColorAt(hit, struck)
      pegs.instanceColor!.needsUpdate = true
      lit = hit
    }
    mouth.visible = !!path && state.win > 0.01
    mouth.scale.setScalar(1 + (1 - state.win) * 0.5)
    before.mesh.visible = state.swap < 0.5
    after.mesh.visible = state.swap >= 0.5
    // The strips squash shut and open again as the values change.
    const fold = Math.max(0.04, Math.abs(Math.cos(state.swap * Math.PI)))
    before.mesh.scale.y = after.mesh.scale.y = fold
  }
  update()

  return {
    group,
    enter() {
      path = null
      before.paint(PACHINKO_BOARD)
      after.paint(PACHINKO_BOARD)
      Object.assign(state, { show: 0, fall: 0, win: 0, swap: 0 })
    },
    play(tl, event) {
      if (event.type !== 'pachinko-drop') return
      const { drop } = event
      path = dropPath(drop.startColumn, drop.pocket, `${event.roundId}:${drop.index}`)
      before.paint(drop.board)
      after.paint(event.nextBoard)
      tl.fromTo(state, { show: 0, fall: 0, win: 0, swap: 0 }, { show: 1, duration: 0.25, ease: 'back.out(2)' }, 0)
      tl.fromTo(state, { fall: 0 }, { fall: 1, duration: 1.35, ease: 'none', immediateRender: false }, 0.25)
      tl.fromTo(state, { win: 0 }, { win: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, 1.6)
      const changes = drop.board.some((value, i) => value !== event.nextBoard[i])
      if (changes) tl.fromTo(state, { swap: 0 }, { swap: 1, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, 2.1)
      tl.to({}, { duration: 0.01 }, 2.7)
    },
    sync(snapshot) {
      const outcome = snapshot.bonus?.kind === 'PACHINKO' ? snapshot.bonus : null
      const drop = outcome?.drops[snapshot.bonusStep - 1]
      path = drop ? dropPath(drop.startColumn, drop.pocket, `${snapshot.round?.roundId}:${drop.index}`) : null
      before.paint(drop?.nextBoard ?? PACHINKO_BOARD)
      after.paint(drop?.nextBoard ?? PACHINKO_BOARD)
      Object.assign(state, { show: drop ? 1 : 0, fall: drop ? 1 : 0, win: drop ? 1 : 0, swap: 0 })
    },
    setPortrait() {},
    bounds: () => ({ width: WALL_W + 0.3, bottom: BUCKET_Y - 0.75, top: RELEASE_Y + 0.2 }),
    update,
  }
}
