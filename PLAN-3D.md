# Legacy Casino — 3D game scenes implementation plan

Replace the four flat game screens (Slots, Blackjack, Poker, Crazy Time) with
real-time three.js scenes, and redesign the interface around them. The backend
plan in [PLAN.md](PLAN.md) is unchanged except where §12 says otherwise.

---

## 1. What "good" means

### 1.1 Why the current UI reads as generic

3D alone will not fix it. These go too:

- Emoji as game art (`7️⃣ 💎 🎭`).
- The same rounded card, thin border and soft gradient on every surface.
- Tiny letter-spaced uppercase eyebrows above every heading.
- Game tables made of dashed boxes in a grid.
- Three columns of chrome squeezing the game into the middle third.
- Rules and marketing copy permanently on screen next to the game.

### 1.2 Art direction: "the Legacy club, after hours"

One venue, four rooms, one material library.

| Element | Direction |
| :--- | :--- |
| Base materials | Black piano lacquer, brushed brass, smoked glass, deep green felt, oxblood leather |
| Light | Warm key from above, cool rim from behind, dark falloff. Reflections come from deliberate light panels, not from a busy HDRI |
| Motif | A single Art Deco fan/sunburst, used on the cabinet crown, card backs, chips and table inlay |
| Slots | Close, jewel-like, high contrast. Esqueleto Explosivo stands in the lobby's retrowave hall (see 7.1), not a fifth room |
| Blackjack / Poker | Quiet and tactile; one pool of light on the felt |
| Crazy Time | The loud room: TV studio, LED walls, beams, glossy floor |
| Type | A high-contrast display serif for titles and big wins, a neutral sans for data. Both self-hosted, open licence |
| Colour rule | Brass is the interface accent. Saturated colour is reserved for outcomes and bet spots |

Crazy Time is another company's product. Keep the mechanics, draw our own wheel,
logo and set, and consider an in-group name.

### 1.3 Realism ceiling

Hard surfaces (cabinets, chips, cards, wheels, tables) can look like a high-end
product render. Convincing humans cannot be done within this scope, so there is
**no 3D dealer or host**: cards leave the shoe on their own, and players are
shown as brass nameplates with avatars.

---

## 2. Fix first: the mockup cannot drive a 3D scene yet

A scene animates toward a known result. Today results are produced inside
timeouts or do not match what is drawn. Found by reading the code:

| # | Problem | Where | Fix |
| :--- | :--- | :--- | :--- |
| 1 | ~~The slot grid is transposed~~ | old `SlotsView.vue` / `stores/slots.ts` | **Closed by removal:** Legacy Reels was replaced by Esqueleto Explosivo (PLAN-EXPLOSIVO.md), grid `[col][row]` from `src/shared/explosivo/` |
| 2 | ~~Free spins still deduct the bet~~ | old `stores/slots.ts` | **Closed by removal** (item 1); a round's free spins are never charged |
| 3 | ~~A 10-chip bet always pays 0~~ | old `stores/slots.ts` | **Closed by removal** (item 1); pays are integer units of 0.1× stake |
| 4 | ~~No 20 paylines and no expanding wilds~~ | old `stores/slots.ts` | **Closed by removal** (item 1); cluster rules in `src/shared/explosivo/` |
| 5 | The wheel does not land on the announced winner. The mock feed matches in only 11 of 54 segment cases; the demo spin picks angle and winner independently | `src/lib/realtime.ts:50`, `src/stores/crazyTime.ts:112` | Send `winningSegment`; derive the angle from it (§7.3) |
| 6 | The wheel groups identical segments together | `src/views/CrazyTimeView.vue:25` | A fixed, interleaved 54-entry order in shared config |
| 7 | A Crazy Time win pays on the pooled stake of everyone on that spot | `src/stores/crazyTime.ts:88` | Store bets per user per spot (also needed for chip stacks) |
| 8 | Cards are drawn with replacement, so duplicates appear | `src/lib/cards.ts:6` | Real shuffled shoe/deck with stable card ids |
| 9 | Double leaves the next bet doubled; split only adds a card | `src/stores/blackjack.ts:135` | Per-hand bets; real split hands |
| 10 | Poker has no board or hole cards in the opening state and picks a random winner | `src/mock/data.ts`, `src/stores/poker.ts:105` | Scripted valid hands in the mock; hand evaluator per PLAN.md §7.4 |

---

## 3. Stack

| Concern | Choice | Reason |
| :--- | :--- | :--- |
| Renderer | `three` 0.187, `WebGLRenderer` (WebGL2) | Mature, and the post-processing libraries below target it. Revisit WebGPU/TSL later |
| Vue integration | Plain three.js behind one Vue component | Direct control of the frame loop, loading and disposal; no TresJS layer |
| Post-processing | `postprocessing` 6.39 | Merges effects into few passes. Its peer range stops below three 0.188, so pin three |
| Ambient occlusion | `n8ao` | Good contact darkening at tunable cost |
| Animation | `gsap` timelines | Seekable, which late join and reduced motion need. Free to use under its own licence, not MIT |
| In-scene text | `troika-three-text` | Sharp text on wheel segments and signs |
| Assets | glTF + `@gltf-transform/cli` (meshopt, KTX2) | Small downloads, GPU-compressed textures (KTX2 needs the KTX tools) |
| Dev tools | `tweakpane`, `stats-gl` | Look development; stripped from production |
| Tests | `vitest`, `@playwright/test` | Landing maths and screenshots |

No physics engine. Every outcome is fixed before motion starts, so motion is
authored.

---

## 4. Architecture

```
Pinia store (truth) ──► Director (event queue) ──► GameScene (pictures)
        ▲                      │                         │
        └──── DOM HUD ◄────────┴──── anchors, cues ◄─────┘
```

```
src/three/
  core/      Stage, loop, quality tiers, asset loader, camera rig, disposal
  look/      environment, materials, post-processing, palette
  fx/        particles, beams, LED shader, motion blur
  kit/       cards, chips, felt, rail, dealer shoe (shared by both tables)
  games/     explosivo/  blackjack/  poker/  crazytime/
src/components/stage/   GameStage.vue, StageOverlay.vue, hud/
src/shared/             pure game rules and config (no three, no Vue)
public/assets/<game>/   glb, textures, audio
```

```ts
interface GameScene<Snapshot, Event> {
  load(assets: AssetLoader): Promise<void>
  sync(snapshot: Snapshot): void                // jump to a state, no animation
  play(event: Event, at: PlayOptions): Promise<void> // startOffsetMs, abort signal
  layout(viewport: Viewport): void              // portrait and landscape cameras
  setQuality(tier: QualityTier): void
  dispose(): void
}
```

Rules:

1. **Scenes never decide anything.** No randomness that affects an outcome.
   Cosmetic jitter is seeded from the round id so all clients match.
2. **Outcome first.** The store receives the result, the director plays it, then
   the HUD reveals the win and updates the visible balance. The ledger value is
   already correct; only its display waits.
3. **Every state is reachable by `sync`.** Reconnect, route change, hidden tab and
   reduced motion all use it.
4. **Late join seeks.** `startOffsetMs = serverNow - roundStart`.
5. **One renderer** for the whole app, moved between routes, so WebGL contexts do
   not pile up. Each scene is a lazy chunk and disposes what it created.
6. **Controls stay in the DOM.** Buttons, chip tray, timers and results are HTML
   over the canvas; the canvas is `aria-hidden`. Nameplates are HTML pinned to 3D
   anchors. Clickable meshes (seats, bet spots) always have a DOM equivalent.

---

## 5. The look: rendering recipe

### 5.1 Pipeline

1. Linear workflow, HDR frame buffer, one tone-mapping step at the end (compare
   AgX and ACES in the lab and pick one).
2. **Environment:** a small scene of emissive softboxes and strips baked with
   `PMREMGenerator`, per room. This is what makes brass and lacquer look
   expensive. A CC0 HDRI (Poly Haven) fills in underneath.
3. **Direct light:** one shadow-casting key, `RectAreaLight` accents, baked AO or
   soft contact shadows for static parts.
4. **Reflections:** blurred planar reflection for the glossy floor and slot deck;
   environment maps everywhere else.
5. **Post:** AO → thresholded mipmap bloom (only emissives cross the threshold) →
   light depth of field on cinematic shots → tone map → vignette, faint grain →
   SMAA.

### 5.2 Materials

| Surface | Technique |
| :--- | :--- |
| Lacquer | `MeshPhysicalMaterial`, clearcoat, faint fingerprint roughness map |
| Brushed brass | Metalness 1, anisotropy with a direction map |
| Felt | Sheen, fibre normal map, printed layout as a decal texture |
| Leather rail | Grain normal map, stitched seam geometry |
| Glass | A thin layer adding reflection and smudges. Avoid real transmission, which costs an extra render pass |
| Chips | Instanced; clay roughness, printed face atlas, metal inlay |
| Cards | Thin rounded mesh, linen normal map, foil back |

### 5.3 Custom shaders

| Shader | Used for |
| :--- | :--- |
| Reel motion blur | Stretches the symbol atlas along spin velocity |
| LED matrix / marquee chase | Cabinet lights, studio walls, top slot |
| Card bend | Vertex deformation for dealing, peeking and squeezing |
| Foil | Angle-dependent shimmer on card backs and premium symbols |
| Volumetric beam | Additive soft cones in the studio (no true volumetrics) |
| Win energy | Payline tubes, winning segment pulse |
| GPU particles | Coin bursts and confetti, instanced |

---

## 6. Assets

Blender is not installed on this machine. Recommended hybrid:

| Asset | Source |
| :--- | :--- |
| Chips, cards, wheel, table bodies, drums, pegs | Generated in TypeScript (lathe, bevelled extrude), so dimensions follow config |
| Slot symbols | Our own SVG shapes → bevelled 3D meshes in metal and gem materials; rendered once into an atlas for spinning |
| Slot cabinet, dealer shoe, ornaments | Modelled in Blender via checked-in `bpy` scripts, with baked AO, exported to glb |
| Surface textures | ambientCG / Poly Haven (CC0) |
| Card faces | Our own SVG deck, generated into an atlas |
| Sound | CC0 samples plus Web Audio synthesis |

Record source and licence of every third-party file in `ASSETS.md`.

---

## 7. Scene specifications

Every scene needs: an idle loop, one landscape and one portrait camera, three win
tiers (small, big, huge), and a reduced-motion path.

### 7.1 Slots — Esqueleto Explosivo (first, sets the bar)

Superseded: Legacy Reels and its five-drum cabinet are gone. The slot scene is
**Esqueleto Explosivo**, specified in [PLAN-EXPLOSIVO.md](PLAN-EXPLOSIVO.md) §4: a
cabinet skin in the slots room (§1.2 — a variant there, not a fifth room) with a
5×5 tile grid from `src/three/kit/tileGrid.ts` (instanced tiles, per-column drop
rig, removal mask) instead of the drum kit. Cabinet, glass, deck, chips and post
settings are shared with the rest of M2.

**Art direction (retrowave, replaces the brass and marigold deco look):**

- **Room:** the cabinet stands about 5 m in front of the lobby's LED wall, using
  the shared `src/three/kit/retroHall.ts`. The wall shows a striped sun,
  mountains and a grid, with neon columns, a mirror floor with a neon grid,
  magenta uprights and a cyan foot line. The papel picado and bokeh decor are
  gone. Entering from the lobby feels like walking up to the machine.
- **Cabinet:**
  - Black lacquer and chrome.
  - Crown: a striped sunset half-sun.
  - Medallion: a calavera etched in cyan neon.
  - Title in chrome-sunset Jost italic capitals.
  - Magenta light boxes, cyan marquee LEDs and deck buttons, a magenta spin dome.
  - Multiplier plaques: cyan-white when lit, magenta behind, violet when dim.
- **Mood:** in the base game, magenta boxes sit under an amber-to-magenta crown.
  In free spins, cyan boxes sit under a magenta crown and the LED wall brightens.
  Big wins surge the room's neon and the wall.
- **Tiles:** each symbol owns a hue, with a lit ground and a neon keyline in it.
  The symbol is drawn larger and self-lit at 0.32–0.48, under the 1.25 bloom
  threshold, so bloom never softens the faces. Cluster outlines are cyan.
  Explosions are cyan-white sparks with magenta embers; free-spin triggers are
  amber.
- **HUD:** the same neon tokens and Jost capitals, scoped to the page.
  - The multiplier ladder lives on the cabinet only; the HUD shows the current
    step.
  - On phones the title wraps to two lines, and the grid hangs from under the top
    bar.
  - The spin key hint sits beside the button.

### 7.2 Shared table kit, then Blackjack

- **Kit:** card atlas and bend shader, instanced chip stacks with a
  break-into-denominations helper, felt, rail, shoe, discard tray, deal / flip /
  collect / pay timelines.
- **Model:** half-moon table, printed 3:2 and S17 arc, five betting circles, chip
  rack on the dealer side.
- **Camera:** seated three-quarter view; eases to your hand on your turn and to
  the dealer for the reveal.
- **Moments:** arcing deal from the shoe, hole-card peek and flip, split hands
  sliding apart, chips raked in or paid out, a spotlight marking whose turn it is.
- **Portrait:** steeper angle framing dealer and your seat; others compressed.

**Built (2026-11-29), in the neon hall:** `src/three/games/blackjack/` (scene,
`heroTable.ts`, `layout.ts`) and `src/three/kit/heroCards.ts` (reusable for poker).

- *Presenter model.* The rest state is always `layout(snapshot)`. `play(event)` reads
  the store's snapshot as of that event (`scene.setSource`, set by the view) and
  animates from what is on the table to that layout in the event's style, so its end
  state equals `sync()` by construction. Late join, abort and reduced motion all land
  on `sync()`. A hidden card arrives as `{ id, hidden }` and is drawn with a blank
  face; identity reaches the scene only when the snapshot reveals it.
- *Table.* Teal felt with a woven nap and a printed layout (3:2 arc, S17 line,
  insurance band, neon-inked circles) plus an emissive print for the glow; padded
  violet leather rail with stitched seams; chrome bead; lacquer apron and pedestal;
  chip rack with eight rolls; shoe whose card block shrinks with the shoe;
  smoked-glass discard tray whose pile grows; lit limits plaque; neon under the rail.
- *Cards.* 63 × 88 × 0.45 mm instanced stock with rounded corners and a vertex bend;
  Jost faces with jumbo indices, geometric courts (framed monogram, no figures), an
  original retrowave back. Atlas 8 × 7 cells, 2944 × 3584 px on high.
- *Motion.* Deal from the shoe on an arc with a turn-over and slide-to-rest; hole
  card peek (far edge lifts) and flip; split hands slide apart; doubled card laid
  sideways; chips pushed from the seat (bets, doubles, splits, insurance), paid from
  the rack, raked to the rack (busts, losses, lost insurance), returned to the seat
  at `table-cleared` while the cards sweep face-down to the tray. Sounds per event.
- *Camera.* Wide betting shot (whole table, rail labels); a round shot on all
  hands; a lean to your hand on your turn (lighter for bots) and to the dealer for
  the reveal. Portrait frames your seat and the dealer. Static under reduced motion.
- *DOM.* Seat plates, hand totals and the dealer total are pinned to anchors and
  update when the scene reports an event has finished (`shown` cue), so a total
  never runs ahead of its card. HUD: chips add to the bet, Clear, Deal (Space),
  H / S / D / P, I / N for insurance, timer, aria-live sentence, ResultBanner on
  the near rail.
- *Budgets measured:* high 116 draw calls / 145k triangles, medium 106 / 157k,
  low 46 / 67k.
- *Open:* courts are typographic, not illustrated; no chip-by-chip stacking
  animation (stacks move as one); the felt print is one bitmap (no vector
  re-render on zoom).

### 7.3 Crazy Time

- **Set:** large vertical wheel with 54 enamel segments, brass pegs, sprung
  flapper, top slot above, LED walls, beams, mirror floor.
- **Landing:** with `s = 360 / 54`, winning segment `k` and seeded jitter
  `j ∈ [-0.35, 0.35]`, the final rotation satisfies
  `θ ≡ -(k + 0.5 + j) · s (mod 360)`, after whole extra turns. A time-based easing
  function drives it, so any client can seek.
- **Flapper:** driven by peg crossings; the same event triggers the tick sound.
- **Bonus rooms**, built one at a time after the main wheel:

| Bonus | Scene |
| :--- | :--- |
| Coin Flip | Heavy two-sided coin on a launcher, scripted flip to the given side |
| Cash Hunt | 108 instanced tiles that shuffle, accept a pick and flip in a wave |
| Pachinko | Peg wall; a path computed backwards from the winning bucket with authored bounces |
| Crazy Time | Door transition to a second wheel with three coloured flappers |

### 7.4 Poker

- **Model:** oval table, leather rail, brass trim, ten seats, dealer puck.
- **Camera:** your seat is always at the bottom (rotate seat order on screen).
- **Moments:** deal around the table, bets pushed forward, chips swept into main
  and side pots, burn and flop with a slight push-in, winning five cards raised
  while others dim.
- **Secrecy:** a hidden card has no rank or suit in scene data. It is never sent,
  rather than sent and drawn face down.
- **Portrait:** the table stands vertically with a near top-down camera.

**Built (2026-11-29), in the neon hall:** `src/three/games/poker/` (`PokerScene.ts`,
`heroTable.ts`, `layout.ts`, `chipColumns.ts`), view `src/views/PokerView.vue`.

- *Presenter model.* As blackjack: the rest state is `layout(snapshot)` and `play(event)`
  animates toward it. Motions run on the scene's own clock, so one card is still in
  flight when the next leaves the deck. The scene owns reduced motion
  (`ownsReducedMotion`): each event applies at once, with no cross-fade.
- *Table.* Violet felt with a neon betting line, gloss racetrack with chrome cup
  holders, stitched leather rail, twin pedestals, dealer puck, deck that shrinks. The
  sun, board outlines and lettering are a decal that stays readable when the table turns.
- *Moments.* Deal from the deck, blinds and bets pushed out, folds slid to the muck,
  bets swept into main and side pots, burn and street with a push-in (landscape only),
  pots flown to the winners, winning five raised with a halo while the rest dim, coins
  from 40 big blinds up. Turn ring: amber for you, cyan for others.
- *DOM.* Nameplates (stack, last action, turn timer, shown hand, amount won), bet tags,
  pot and side pots, and "Sit" on empty seats are pinned to anchors and update on the
  `shown` cue. HUD: your cards and hand name, Fold / Check / Call / Raise (F, C, R),
  All in, size presets with slider and field (your chips preview the amount), aria-live
  sentence, table picker in a slide-over, ResultBanner for pots of 40 big blinds up.
- *Secrecy.* A hidden card has a blank face in scene data, deck and muck included.
- *Budgets measured:* high 95–102 draw calls / 317–346k triangles, medium 94 / 317k,
  low 40 / 131k.

---

## 8. Interface redesign

- **Immersive game routes:** the stage fills the viewport. Left rail becomes an
  icon strip; activity and chat move into one slide-over drawer.
- **HUD:** balance top right, actions and chips along the bottom, round info top
  left. Rules and paytable open on demand.
- **Chip tray:** chip images rendered from the 3D chips.
- **Lobby:** a live 3D hall (this replaces the earlier "rendered stills, no live
  canvas" plan; see 8.1). The 2D lobby stays as the fallback.
- **Rest of the app:** markets, leaderboard and activity adopt the same type,
  materials-inspired surfaces and spacing, without 3D.
- **Themes:** theme tokens style the HUD. Scene lighting has its own single source
  in `look/palette.ts`; themes do not relight the rooms.
- **Interface style (replaces the brass-and-lacquer look in §3):** retrowave
  across shell and pages, after the lobby hall. Jost only; wide capitals and
  chrome-sunset page titles; sunset primary buttons; smoked panels with a neon top
  edge; a still night-sky glow backdrop (`SynthBackdrop.vue`); the sunset mark
  (`SunMark.vue`) in place of the Deco fan. Themes: Synthwave, Midnight, Vaporwave.

### 8.1 Lobby hall

A full-screen retrowave hall, "the Legacy club after dark", is the landing page.
- **Wall:** a 26 m LED wall shows a striped synthwave sun, wireframe mountains and
  a perspective grid, through an LED dot mask.
- **Room:** neon columns in magenta and cyan, a mirror floor with a glowing grid,
  and neon outlines on every station.
- **Stations,** left to right: the Esqueleto Explosivo cabinet (the same
  retrowave machine as in the game), a half-moon blackjack table, our 54-segment money wheel in chrome on
  a gold hub, and an oval poker table under chrome lamps.
- **Station colours,** used in both the scene and the DOM:
  - slots: magenta
  - blackjack: cyan
  - wheel: amber
  - poker: violet

Hover lifts a station's light, pool and neon group.

- **Monitors:** two realistic screens hang at the back on ceiling poles. High
  behind the slot cabinet and turned toward the room: the two busiest open markets with
  their leading odds. On the wall right of the wheel: the top three by net worth
  plus your rank.
  - Thin black bezel, metal lip, power light and glossy glass; they show in the
    floor mirror (high tier). Three draw calls; the lamp cables share the
    hardware's call and stop where they would cross a screen.
  - `monitorScreen.ts` paints the pictures from the snapshot (`useLobbyScreens`).
    `LobbyMonitors.vue` lays one link over each screen (`lib/quad.ts`), with the
    same facts as screen-reader text.
  - Hover or focus brightens a screen. Click flies up to it, then opens
    `/markets` or `/leaderboard`. On narrow or portrait screens they are scenery.
- **Code:**
  - Scene in `src/three/games/lobby/`: stations in `stations.ts`, everything else
    in `LobbyScene.ts`.
  - Reusable pieces in `src/three/kit/`: `cards.ts`, `chips.ts`, `wheel.ts`,
    `tables.ts` (with `TableStyle`, deco or neon), `neon.ts`, `retroHall.ts` (room
    and LED wall, shared with the slot game) and `batch.ts`.
    `neon.ts` draws every tube in one call, with per-group gain.
  - View in `LobbyView.vue`, plus `components/lobby/StationNav.vue` and
    `useStations.ts`.
- **Layout:**
  - The route has `meta.stage`, so the app shell uses the icon rail, drops the top
    bar and floats the balance, sound and chat controls over the canvas.
  - The hall fills `100dvh`. The member plaque, roster and positions follow below,
    reached by scrolling. The hall carries no headline or greeting (its heading is
    for screen readers only).
- **Type:** Jost, in wide-tracked capitals with a neon `text-shadow`. Neon tokens
  are `--c-neon-*` in `style.css`.
- **Live data:** the wheel follows the live round with the same `wheelAngle` maths
  as the 2D wheel. Seated players get bets and cards on the tables. The scene
  decides nothing, and its cosmetic layout is seeded.
- **Interaction, all in the hall:**
  - The overview camera has gentle parallax and sway.
  - Each station's neon name plate is the link itself (DOM, projected from an
    anchor). Hover or focus raises it and shows its live line.
  - Click flies the camera in (about 1 s), then routes.
  - Drag, or the arrow keys, walk between stations. The keys work wherever the
    focus is, except in controls that use them (fields, dialogs, menus).
    Focus follows the camera, and Enter opens the room in view.
    Escape returns to the overview.
- **Narrow or portrait:** one station at a time, with a swipeable neon card over
  the bottom of the stage. The picture is lifted with a view offset.
- **Accessibility:** the canvas is aria-hidden, and the plates and cards are real
  links with full labels.
- **Fallback:** without WebGL2 the 2D lobby is used.
- **Reduced motion:** no flights, parallax, sway or tube hum.
- **Budget:**

  | Tier | Draw calls | Triangles |
  | --- | --- | --- |
  | High | about 187 | 498k |
  | Medium | 127 | 340k |
  | Low | 78 | 212k |

  - Medium drops the key shadow map.
  - Medium keeps dark and small props out of the mirror (layer 1).

---

## 9. Performance, fallback, accessibility

These are targets to measure against, not measured results.

| | High | Medium | Low |
| :--- | :--- | :--- | :--- |
| Typical device | Desktop discrete GPU | Laptop, new phone | Older phone |
| Frame rate | 60 | 45–60 | 30 |
| Max pixel ratio | 2 | 1.5 | 1.15 |
| AO / depth of field | both | AO, half resolution | none |
| Bloom | full | full | reduced |
| Planar reflection | 1024 | 512 | baked |
| Shadows | 2048 | 1024 | contact only |
| Triangles / draw calls | 800k / 200 | 450k / 150 | 250k / 100 |

- Choose a tier from a short startup benchmark, adjust resolution if frame time
  drifts, and let the user override it.
- Download per scene: at most 4 MB compressed. The 3D code loads only on game
  routes; the entry bundle (about 71 KB gzipped today) should not grow noticeably.
- Idle at 30 fps; stop rendering when the tab is hidden or the stage is offscreen.
- Handle WebGL context loss by rebuilding and calling `sync`.
- Without WebGL2, show the 2D view (kept, and corrected per §2).
- `prefers-reduced-motion`: static camera, no spin or flight, short cross-fade to
  the result. No flashing faster than three times per second in any mode.
- Keyboard operation and `aria-live` announcements work with the canvas disabled.
- Sound starts only after a user gesture and has a visible mute.

---

## 10. Testing

| Check | Method |
| :--- | :--- |
| Landing is correct | Unit test every wheel segment, every reel stop, both coin sides, every pachinko bucket |
| Director | Queueing, abort, seek, route change mid-animation |
| Visual regressions | `/lab` route with fixed clock and seed; Playwright screenshots per scene, tier and orientation |
| Budgets | Assert `renderer.info` counts and asset sizes in CI |
| Leaks | Switch routes 20 times; geometry and texture counts return to baseline |
| Real devices | Manual pass on desktop, an iPhone and a mid-range Android before each milestone closes |

---

## 11. Milestones

Day figures are rough estimates for focused work and will move with art iteration.

| # | Milestone | Done when | Days |
| :--- | :--- | :--- | :--- |
| M0 | Correct the data layer (§2), outcome-first store events, `src/shared/` rules | Every §2 item has a passing test or a corrected view | 3–5 |
| M1 | Engine and look lab: stage, loop, tiers, loader, environment, materials, post | `/lab` shows a lacquer, brass, felt and glass study you like, within budget | 4–6 |
| M2 | **Esqueleto Explosivo, complete**, with the immersive HUD and sound (sub-milestones C0–C4 in PLAN-EXPLOSIVO.md §8) | Plays end to end on desktop and phone. **Look approval gate** | 15–26 |
| M3 | Table kit and Blackjack | All actions including split and double animate and resume from `sync` | 7–10 |
| M4 | Poker | Ten seats, side pots, showdown, no hidden card data in the scene | 5–8 |
| M5a | Crazy Time wheel, top slot, set | Two clients land the same segment, including a late joiner | 6–9 |
| M5b | Four bonus rooms | Each lands every possible result correctly | 10–15 |
| M6 | Lobby and remaining pages, audio mix, performance and accessibility pass | §9 targets measured on real devices | 5–8 |

Total: about 48–73 days. Do not start M3 until M2 is approved: it sets the
materials, lighting and HUD that everything else reuses. If it does not look
right there, change direction while only one scene exists.

---

## 12. Changes to PLAN.md

- §3: add the 3D stack to the "Animation & audio" row.
- §4: add immersive game routes and the scene palette exception to the token rule.
- §7.2: the round payload carries `winningSegment` and `startedAt`; clients derive
  the angle.
- §10.1: add the scene checks from §10 above.
- §11: slot M0–M6 ahead of or beside backend phases. The `src/shared/` rules from
  M0 are the same ones the server will use.

---

## 13. Risks

| Risk | Mitigation |
| :--- | :--- |
| Looks like a tech demo, not a casino | Lock references for each room before modelling; approval gate at M2; spend time on lighting and timing before adding effects |
| Phones overheat or drop frames | Tiers from M1, test on a real phone every milestone |
| Hero modelling stalls | Procedural first version of every asset; swap in better models later behind the same names |
| Crazy Time scope grows | Ship the wheel with a simple bonus result card, then add rooms one by one |
| Bloom and effects make it garish | Only emissives bloom; one bright focal point per shot |
| Animation hides or delays information | Every sequence is skippable; results are announced in the HUD |
