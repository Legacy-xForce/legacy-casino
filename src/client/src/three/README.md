# src/three — the engine

Everything a game scene needs: one shared renderer, a frame loop, quality tiers,
post-processing, a look library (materials, lighting, reflective floor, contact
shadows) and effects. The contract is in `core/types.ts`. Open `/lab` (development builds) to see the
pipeline: `?tier=low|medium|high`, `?t=<seconds>` (frozen clock for
screenshots), `?clean` (hide the dev panel and stats), `?nowebgl` (test the fallback).

```
core/   stage, loop, renderer, quality, director, camera, timeline, rng, assets, dispose, projection
look/   palette, materials, textures, environment, reflector, contactShadows, lights, post
fx/     particles, led, beam, glowTube
games/  one folder per scene (owned by scene authors)
```

Keep three.js out of the entry bundle. Import scenes lazily and only through
`GameStage`. Never import `@/three/...` from a store, `src/shared` or a non-lazy view.

## Hosting a scene

```vue
<GameStage
  :factory="() => import('@/three/games/slots').then((m) => m.createScene)"
  :channel="store.channel"
  :snapshot="store.snapshot"
  @cue="onCue"
  @pick="onPick"
>
  <template #fallback>…the 2D view…</template>
  <template #anchor="{ anchor }">…HTML pinned to a 3D point…</template>
</GameStage>
```

`GameStage` fills its parent, so give the parent a size. It shows a brass loading
mark with progress. If WebGL2 is missing or loading fails, it renders `#fallback`
and attaches no presenter. The canvas is `aria-hidden`; controls and results stay
in the DOM.
- Optional props: `tier`, `frozenTime`, `label`.
- Events: `cue`, `pick`, `ready(scene)`, `error`.
- Exposed: `stage`, `sync()`.

## The director contract

The director attaches your scene to `channel`. It calls these:
- `sync(snapshot)` on mount, on reconnect, when the tab returns after more than 1.5 s hidden, and whenever the snapshot changes while nothing is playing.
- `play(event, { signal, startOffsetMs })` for each event, in order. Under reduced motion it calls a short cross-fade to `sync` instead of `play`.

Rules for stores and scenes:
- A store sets the snapshot (the outcome) and calls `channel.play(event)` in the same tick.
- The end state of `play` must equal `sync(snapshot)`. The director re-syncs when the queue drains, so a mismatch shows up as a jump.
- `play` must resolve on abort and seek to `startOffsetMs`. `playTimeline` does both.
- Scenes never decide outcomes. All cosmetic randomness comes from `createRng(roundId)`.

## A minimal scene

```ts
import { Mesh, PerspectiveCamera, Scene, SphereGeometry } from 'three'
import type { GameSceneFactory } from '@/three/core/types'
import { CameraRig, createRng, createTimeline, DisposeBag, fitDistance, playTimeline } from '@/three/core'
import { ContactShadows, keyLight, materials, ReflectiveFloor } from '@/three/look'

type Snapshot = { lit: boolean }
type Event = { type: 'win'; roundId: string }

export const createScene: GameSceneFactory<Snapshot, Event> = (context) => {
  const scene = new Scene()
  const camera = new PerspectiveCamera(32, 1, 0.1, 60)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const post = { exposure: 1, bloomThreshold: 1.1, vignette: 0.45 }
  let ball!: Mesh

  return {
    scene, camera, post,
    async load(onProgress) {
      scene.environment = context.environment('slots')
      const floor = bag.track(new ReflectiveFloor({ size: [30, 30], resolution: context.settings.reflectionSize }))
      ball = new Mesh(bag.track(new SphereGeometry(0.3, 64, 32)), bag.track(materials.lacquer()))
      ball.position.y = 0.3
      ball.userData.pickId = 'ball'                     // tap → onPick('ball') and @pick
      const key = keyLight(context.settings, { position: [0, 4, 2], target: [0, 0, 0] })
      const shadows = bag.track(new ContactShadows({ size: [3, 3], resolution: context.settings.contactShadowSize }))
      scene.add(floor, ball, key, key.target, shadows)
      onProgress(1)
    },
    sync(s) { ball.scale.setScalar(s.lit ? 1.1 : 1) },
    play(event, options) {
      const rng = createRng(event.roundId)              // cosmetic only
      const tl = createTimeline()
      tl.to(ball.position, { y: 0.3 + rng.range(0.3, 0.5), duration: 0.4, yoyo: true, repeat: 1 })
      tl.call(() => context.emit({ type: 'win' }))      // cues and sounds go in call()
      tl.to(ball.scale, { x: 1.1, y: 1.1, z: 1.1, duration: 0.3 })
      return playTimeline(tl, options)                  // seeks to startOffsetMs, resolves on abort
    },
    update(dt, elapsed) { rig.update(dt, elapsed) },
    layout(v) { rig.set({ position: [0, 1, fitDistance(2, 1.2, 32, v.width / v.height)], target: [0, 0.3, 0], fov: 32 }) },
    setQuality() { /* floor.setResolution(context.settings.reflectionSize), applyShadowQuality(key, …) */ },
    dispose() { rig.dispose(); bag.dispose() },
  }
}
```

Note: the stage calls `layout` only after `load` resolves.

## Frame loop and quality

- The loop idles at 30 fps and runs at full rate while anything holds `context.keepAwake()`. Pointer movement wakes it for a moment. It stops when the tab is hidden or the canvas is offscreen. The director holds it awake for the whole of every `play()`; hold it yourself for anything else that moves (`CameraRig.moveTo` does).
- With `context.frozenTime` set (`?t=`), `update` always gets `dt = 0` and `elapsed = t`. Drive idle motion from `elapsed`, not by accumulating `dt`, so screenshots are deterministic.
- **Tiers.** Precedence is `?tier`, then the user override (`setQualityOverride`, stored in localStorage), then detection (GPU name heuristic plus a fill-rate probe, cached).
- **Budgets** live in `context.settings` (see `core/quality.ts`). When the tier changes, `setQuality(tier)` is called; resize render targets there.

| Tier | Pixel ratio | AO | DoF | Reflection | Shadow map | SMAA | Particles | Target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| high | 2 | full | yes | 1024 | 2048 | yes | 1 | 60 fps |
| medium | 1.5 | half | no | 512 | 1024 | yes | 0.6 | 45 fps |
| low | 1.15 | off | no | 0 | 0 | no | 0.35 | 30 fps |

- **Resolution scaling.** While the loop is awake, resolution drops (down to 0.6) when frames are slow and recovers later.
- **Context loss** is handled for you: the stage tears the scene down and builds it again, then the director calls `sync`. So `load` must be repeatable. In dev, `simulateContextLoss()` (or the /lab panel button) tests this.

## Post

Pass order: render → N8AO → [DoF] → bloom + exposure + tone mapping → SMAA + finish. Finish is saturation, contrast, vignette and grain.
- `scene.post` is read every frame, so you can animate it (bloom pulse on a win, exposure dip).
- Depth of field is on only when `post.focusDistance` is set **and** the tier allows it.
- Bloom is thresholded: only HDR values above `bloomThreshold` (about 1.1) glow. Use `led()` / `glow()` materials or emissive above 1 for things that should glow.
- Tone mapping is **AgX** by default. It keeps saturated brass and LED colours from clipping to yellow-white, and holds highlight detail on lacquer better than ACES. ACES is punchier but skews warm highlights; compare them in /lab. Override per scene with `post.toneMapping`.

## Look library (`@/three/look`)

**Palette.** Scene colours come from `palette` (hex) and `color(name | hex, intensity)`, which returns a linear `Color`. `celebration` holds the confetti colours. Do not hard-code colours in scenes.

**Materials.** Every function returns a **new** material that you own and dispose. Shared procedural textures are safe to dispose; three re-uploads them.
- `lacquer({ color, repeat, clearcoatRoughness = 0.06, smudge = 1 })`: black piano lacquer; the clearcoat does the reflecting.
- `brass({ color, repeat, brushed: 'linear' | 'radial' | 'none', roughness = 0.38, anisotropy = 0.75, rotation })`: anisotropic. `radial` expects a disc whose UVs span the unit square.
- `polishedBrass({ color, roughness = 0.16 })`, `chrome({ roughness = 0.04 })`.
- `felt({ color, repeat = 4, sheen = 0.6 })`, `leather({ color, repeat = 3 })`.
- `smokedGlass({ color, opacity = 0.35 })`: no transmission pass; reflections stay full strength. Give the mesh a `renderOrder` above what is behind it.
- `led({ color, intensity = 4, base })`, `glow({ color, intensity, opacity })` (additive, unlit), `matte({ color, roughness })`.

**Environment.** `context.environment('slots' | 'table' | 'studio')` returns a cached PMREM texture baked from emissive softboxes.
- Use it as `scene.environment = …` and scale with `scene.environmentIntensity`.
- **Gotcha:** while `scene.environment` is in use, three ignores `material.envMapIntensity`. For a per-material strength, set `material.envMap = context.environment(…)` explicitly as well.

**Floor and shadows.**
- `new ReflectiveFloor({ size, resolution, color, roughness = 0.28, mirror = 1, minReflectance = 0.1, blur = 0.55, distortion = 0.12, repeat = 6, specular = 0.15 })`: a blurred planar mirror mixed by roughness and Fresnel. Members: `.mirror`, `.blur`, `.minReflectance`, `setResolution(px)` (0 = environment only).
- `new ContactShadows({ size, resolution, height = 1.2, blur = 3, darkness = 1.4, opacity = 0.85, auto = false })`: rendered once. After moving things, set `.needsUpdate = true`, or set `auto` for moving objects (this costs a depth pass every frame). Exclude an object with `userData.noContactShadow = true`.

**Lights.**
- `keyLight(settings, { position, target, color, intensity = 60, angle, penumbra, near, far })`: a SpotLight whose shadows follow the tier.
- `applyShadowQuality(light, settings)`.
- `areaLight({ position, target, width, height, color, intensity })`: a RectAreaLight, used for the cool rim.

**Textures** (`textures.*`). All are procedural and tileable. None are downloaded.
- `fbm`, `heightToNormal`, `feltNormal`, `feltMottle`, `leatherNormal`, `leatherRoughness`.
- `brushedRoughness`, `radialBrushDirection`, `radialBrushRoughness`.
- `smudges`, `floorRoughness`, `floorNormal`, `noise`.
- `tiled(tex, x, y?)`.
- `textTexture(text, { width | 'fit', height, font, align, padding })`.

## Effects (`@/three/fx`)

- `new ParticleBurst({ kind: 'coins' | 'confetti', count, material? })` is GPU-instanced, one draw call. Motion is analytic in the shader.
  - `.emit({ origin, direction, spread, speed, size, life, stagger, gravity, drag, count, seed, time })`
  - `.update(elapsed)`, `.active`, `.stop()`
  - Seed bursts from the round id. Scale `count` by `context.settings.particleScale`.
- `new LedPanel({ width, height, columns, rows, source, sourceColumns, color, intensity, offColor, scroll, chase, chasePeriod, chaseHz })` is a dot-matrix display that samples any texture.
  - Methods: `.setSource(tex)`, `.update(elapsed)`.
  - For scrolling text, use `textTexture(text, { width: 'fit' })` with `sourceColumns: ledColumnsFor(tex, rows)`.
- `new MarqueeBulbs({ points, radius, color, intensity, floor, chasePeriod, chaseHz, halo })` draws instanced bulbs with an incandescent chase. Members: `.chase`, `.chaseHz`, `.update(elapsed)`.
- `new LightBeam({ length, radius, sourceRadius, color, intensity, dust })` is a volumetric cone. Members: `.aim(from, to)`, `.intensity`, `.update(elapsed)`.
- `new GlowTube({ points | curve, radius, color, intensity, segments, closed, progress, additive })` is a neon tube. Members: `.progress` (draw-on), `.pulse`, `.setPoints()`, `.update(elapsed)`.
- **Flashing rule:** `MAX_FLASH_HZ = 3`. Chase rates are clamped to it. Do not flash anything faster yourself.

## Core helpers (`@/three/core`)

- `createRng(seed)`: `next()`, `range(a, b)`, `int(a, b)`, `pick(list)`, `sign()`, `gaussian()`, `fork(label)`. Also `hashSeed(seed)`.
- `createTimeline(vars?)` returns a paused gsap timeline.
- `playTimeline(tl, { signal, startOffsetMs })` resolves on completion or abort.
  - Tweens and `call()` callbacks before the offset are applied silently: `call()` does not fire for skipped time, so put state in tweens.
  - An offset past the end jumps to the end.
- `tween(target, vars, options)`, `wait(ms, signal?)`.
- `advance(options, ms)` returns a new `PlayOptions` with `startOffsetMs` reduced by `ms`, for chaining steps.
- `new CameraRig(camera, context)`:
  - `.set(pose)`, `.moveTo(pose, { duration, ease, signal })` (jumps under reduced motion), `.update(dt, elapsed)`, `.dispose()`.
  - `.parallax` (0.035) and `.sway` (0.006) control idle motion; both are 0 under reduced motion.
- `fitDistance(width, height, fovDeg, aspect, margin = 0.08)`.
- `new DisposeBag()`: `.track(x)` returns `x`; also `.defer(fn)` and `.dispose()`. Plus `disposeObject(root)` and `disposeMaterial(m)`.
- `new AssetLoader(onProgress)`:
  - `.track(promiseOrFn, weight)`, `.run(syncFn, weight)` (yields to paint first).
  - `.texture(url, { srgb, flipY })`, `.gltf(url, weight = 3)` (Meshopt supported).
- **Anchors.** Call `context.setAnchors([{ id, position }])`. The stage projects them every frame for the `#anchor` slot.
- **Picking.** Set `userData.pickId` on an object or a parent. The stage raycasts on tap, then calls `scene.onPick(id)` and emits `@pick`.
- `projectToScreen`, `findPickId`, `pick`.
- `setQualityOverride(tier | null)`, `getQualityOverride()`, `onQualityOverride(fn)`. Use these for the settings UI.
- `supportsWebGL2()`, `prefersReducedMotion()`.

## Checklist for a scene

- Create every geometry, material, texture and render target through `bag.track()`, and call `bag.dispose()` in `dispose()`.
- `load` must be repeatable, because context loss rebuilds the scene.
- `play` must seek, resolve on abort, and end exactly at `sync(snapshot)`.
- Under reduced motion: no camera moves, no idle sway, no particles. The director already cross-fades instead of calling `play`.
- Budgets per tier are 800k / 450k / 250k triangles and 200 / 150 / 100 draw calls. Check them in the /lab stats overlay, or read `stage.stats`.
- Scene colours come from `palette`. Glowing things go above the bloom threshold, and nothing flashes faster than 3 Hz.
