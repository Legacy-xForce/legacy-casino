# 3D lobby — implementation plan

Replace the flat lobby cards on desktop with a **live three.js room**: a retro
neon arcade with glowing slot cabinets, a blackjack table and a large monitor.
Clicking a prop takes the player to that game; the monitor shows leaderboard and
group stats. Phones and devices without WebGL2 keep the existing 2D lobby.

> **IP note:** "GTA VI / Vice City" is used only as a *mood reference* — 1980s
> coastal neon, palm silhouettes, magenta/cyan light, chrome and grid floors.
> No Rockstar artwork, logos, vehicles, characters, fonts or music. The room is
> an original set in the Legacy club, not a recreation of a game location.

---

## 1. Decisions

| Decision | Choice |
| :--- | :--- |
| Room | A **fifth** room: the neon arcade lobby. The four game rooms keep the "club, after hours" art direction. |
| Camera | One composed, fixed shot with subtle pointer parallax. No walking, no free orbit. |
| Props | Glowing slot cabinets → `/games/slots` (Esqueleto Explosivo), blackjack table → `/games/blackjack`, monitor → leaderboard/markets. Pool table dropped. |
| Monitor | Four channels: top 3 + your rank, daily/chips stats, live activity ticker, open markets ticker. Cycling, not all at once. |
| Text | Every letter the player must read is **DOM**, pinned to 3D anchors — never in-scene text. Fonts stay Bodoni Moda (display) + Jost (data). |
| Devices | Desktop: animated 3D. Mobile / no WebGL2 / low tier: current 2D lobby. |
| Scope | Idle scene, not a game: no outcomes, no RNG that matters, no stage-channel events except focus transitions. |

This deliberately overrides two lines of [PLAN-3D.md](PLAN-3D.md): §1.2 becomes
"five rooms", and §8's "no live canvas in the lobby" becomes "live canvas on
desktop, stills/2D on mobile". The game scenes themselves are unchanged.

---

## 2. Starting point

Already in the repo (M1 engine): `src/three/core/` has the shared renderer,
frame loop (30 fps idle, `keepAwake`, `frozenTime`), quality tiers, seeded RNG,
seekable GSAP timelines and disposal helpers; `src/three/look/` has the palette,
materials, environment, reflector and textures; `src/components/stage/hud/`
has the game shell HUD pieces; `supportsWebGL2()` exists in `core/renderer.ts`.

Not yet present: any `src/three/games/*` scene or `src/three/kit/*`. The lobby
scene is the first real scene, so its kit must be named for reuse — the slot
cabinet and blackjack table will be upgraded, not replaced, when those games
get their own scenes.

---

## 3. The room

### 3.1 Composition (one fixed shot)

- **Foreground left:** three slot cabinets in a slight arc. All three route to
  Esqueleto Explosivo; visual variety comes from different marquee animations,
  not different games. Brass/chrome bodies, dark glass, emissive symbol reels,
  LED strips along the base, floor reflection.
- **Foreground right:** a compact blackjack table under a warm pool of light —
  a preview of the real table kit (felt, rail, shoe, five betting circles).
- **Back wall:** the monitor, centred and large enough for the DOM overlay to
  be readable at a glance; flanked by slim neon signs for Crazy Time and Poker
  (secondary hotspots, or pure set dressing if scope is tight).
- **Set:** dark terrazzo floor with a faint grid, palm-leaf silhouettes against
  a magenta-to-violet horizon strip, vertical LED tubes, a low fog line, and a
  single Art Deco fan motif in the crown above the monitor to keep the room in
  the same venue as the other four.
- **One bright focal point per shot:** the monitor; the cabinets pulse in
  sequence, never all at once. No flashing above 3 Hz (PLAN-3D.md §9).

### 3.2 Palette and materials

Add a `neon` block to `src/three/look/palette.ts` — magenta, cyan, violet,
hot amber, deep indigo — and an `EnvironmentPreset` of `'lobby'` (engine type
addition is allowed by `core/types.ts`). Reuse the existing lacquer, chrome,
brass and glass materials; neon comes from emissive strips and thresholded
bloom, not from painting everything bright. UI theme tokens in `src/style.css`
stay brass — the room has its own lighting source, and themes do not relight it.

### 3.3 Idle animation

- Cabinet marquee chase and a slow reel glimmer; LED tubes breathe out of phase.
- Monitor emits a faint scanline pulse; horizon grid creeps slowly.
- Pointer parallax: `StageContext.pointer` nudges the camera and the neon
  reflections by a few pixels. It never moves a hotspot off its DOM label.
- `prefers-reduced-motion`: static camera, no chase, no parallax, no fog drift —
  a lit still of the same room.
- 30 fps idle via `FrameLoop`; `keepAwake()` only during a focus transition.

---

## 4. Interaction

### 4.1 Hotspots

- Pure config in `src/shared/lobby/hotspots.ts` (no Vue, no three):
  `{ id, label, route, anchorId, pickId, order }`.
- Each interactive mesh sets `userData.pickId`; `LobbyScene.onPick(pickId)` emits
  a DOM cue. Raycasting is limited to this small pick list, so decorative meshes
  cannot steal clicks.
- Hover/focus: the prop's emissive intensity eases up and a DOM label brightens.
  Clicking a slot cabinet, the table or the monitor navigates to its route; the
  monitor's Crazy Time / Poker signs are secondary hotspots.
- **Every hotspot has a DOM equivalent**: a real `<RouterLink>` label pinned to
  its 3D anchor via `StageContext.setAnchors()` and rendered by
  `HotspotLayer.vue`. Keyboard tab order follows `hotspots.order`, with visible
  focus rings and `aria-label`s. The canvas stays `aria-hidden`.
- Clicking routes directly (no interstitial preview); a short 250 ms focus
  ease on the mesh is skippable and never delays navigation.

### 4.2 Monitor overlay

- The screen is 3D geometry (bezel, emissive panel, glass, soft bloom); the
  content is `MonitorPanel.vue` positioned at the `monitor` anchor and scaled
  with the projected viewport. This keeps numbers crisp and accessible.
- Four channels, cycling every ~8 s with visible prev/next controls:
  1. **Leaderboard** — top 3 by net worth plus "you are #N" (from the rank list
     used by `LeaderboardView`).
  2. **Daily stats** — chips wagered today, biggest hit, active players, streak.
  3. **Activity ticker** — last few events from `useActivityStore()`.
  4. **Open markets** — two or three probabilities from `useMarketsStore()`;
     each row is a link to `/markets/:id`.
- Data comes from stores, not from the scene. Updates are 1 Hz or event-driven;
  no WebGL redraw is needed for text changes. `aria-live` is off for the
  auto-cycling ticker (it would spam a screen reader) and on for the manually
  selected channel.
- Clicking the monitor opens the existing leaderboard drawer/route; clicking a
  market row opens that market.

---

## 5. Files and ownership

```
src/shared/lobby/hotspots.ts          # pure hotspot config and channel ids
src/three/games/lobby/LobbyScene.ts   # implements GameScene<LobbySnapshot, LobbyEvent>
src/three/kit/neonRoom.ts             # floor, walls, LED tubes, horizon, palms
src/three/kit/slotCabinet.ts          # reused/upgradeable for Esqueleto Explosivo
src/three/kit/blackjackTable.ts       # reused/upgradeable for Blackjack
src/components/stage/LobbyStage.vue   # canvas host + anchors + fallback gate
src/components/stage/HotspotLayer.vue # DOM labels/links over the canvas
src/components/lobby/MonitorPanel.vue # the four channels
src/views/LobbyView.vue               # chooses 3D (desktop) vs 2D (mobile)
src/audio/lobby.ts                    # gesture-gated synth pad, mute
ASSETS.md                             # provenance of any third-party file
```

`LobbyScene` implements the existing `GameScene` contract: `load()`, `sync()`
(enable/disable hotspots, select monitor channel), `play()` (focus ease,
seekable/abortable), `update()`, `layout()` (landscape shot; portrait simply not
used on desktop), `setQuality()`, `onPick()`, `dispose()`. No outcome is decided
in the scene; cosmetic variation is seeded through `src/three/core/rng.ts`.

---

## 6. Performance, fallback, accessibility

- Gate on `supportsWebGL2()`, viewport width and detected tier: 3D only when
  WebGL2 is available and the device is not phone-width; otherwise render the
  current `LobbyView` cards unchanged. `?nowebgl` forces the fallback for tests.
- Scene download budget ≤4 MB compressed; 3D code is a lazy chunk and the entry
  bundle must not grow noticeably. Idle 30 fps, stop when hidden/offscreen,
  rebuild and `sync()` on WebGL context loss.
- Low tier: no planar reflection, no depth of field, reduced bloom, fewer LED
  tubes; keep the monitor and hotspot labels legible.
- Contrast: run the existing style/contrast tests on the DOM overlay against a
  bright stage (worst case), as `GameShell` already does for game HUDs.
- Sound: an original, quiet synth pad starts only after a user gesture, shares
  the global mute control, and is off by default in the lab.

---

## 7. Testing

| Check | Method |
| :--- | :--- |
| Hotspot routing | `node scripts/shot.mjs --url http://localhost:5173/ --click <selector>`; assert route changes for slots/table/monitor |
| Keyboard | Tab through every DOM hotspot label; Enter navigates; focus ring visible |
| Fallback | `?nowebgl` and phone viewport render the 2D lobby; no canvas mounted |
| Monitor | Each channel shows store data; clicking a market row opens the market |
| Determinism | `/lab` with `?t=` frozen clock and seeded RNG; screenshot diff per tier |
| Reduced motion | Emulate `prefers-reduced-motion`: static room, labels still clickable |
| Budgets/leaks | `renderer.info` draw calls/triangles and ≤4 MB assets; 20 route switches return to baseline |
| Contrast | DOM overlay text passes against the bright stage |

---

## 8. Milestones

| # | Milestone | Done when | Days |
| :--- | :--- | :--- | :--- |
| L0 | Config, palette, fallback gate | Hotspot map and neon palette checked in; `?nowebgl` shows the 2D lobby; tests scaffolded | 1 |
| L1 | Room, lighting, fixed camera | The still shot is approved against reference images; idle motion and reduced-motion path work | 4–6 |
| L2 | Hotspots + monitor | All props and DOM labels route correctly; four monitor channels read from stores; keyboard complete | 3–4 |
| L3 | Validation | Screenshot diff, budgets, leak test, contrast, audio/mute, desktop device pass | 2–3 |

About **10–14 days**, can start immediately: it depends on the M1 engine that
already exists and does not block the game scenes. **Look approval at L1 is a
gate** — if the room reads as a tech demo rather than a premium arcade, change
lighting and composition before adding the monitor or the other props.

Suggested order: L0 → L1 (get the shot right) → L2 → L3. Do not build all four
monitor channels until L1 is approved.

---

## 9. Changes to existing documents

| File | Change |
| :--- | :--- |
| `PLAN-3D.md` §1.2 | "One venue, five rooms" — add the neon arcade lobby with its own palette |
| `PLAN-3D.md` §7 | Add a lobby scene spec; §7.1–7.4 (the four game rooms) stay as they are |
| `PLAN-3D.md` §8 | Desktop lobby is a live canvas; mobile keeps cards/stills |
| `PLAN-3D.md` §11 | Add L0–L3; no change to M0–M6 |
| `CLAUDE.md` Layout | Add `src/shared/lobby/`, `src/three/games/lobby/`, `src/three/kit/neonRoom.ts`, `src/components/stage/HotspotLayer.vue` |
| `README.md` | Replace the lobby screenshot after L1 and describe the clickable room |
| `PLAN-EXPLOSIVO.md` | Note that the lobby's slot cabinets route to Esqueleto Explosivo |

---

## 10. Risks and mitigations

| Risk | Mitigation |
| :--- | :--- |
| Neon looks cheap or garish, not premium | Reference lock at L0 (original 80s neon-coast mood, no GTA assets), brass/chrome materials retained, one focal light, L1 approval gate |
| Text unreadable over a bright room | All text is DOM on plates with tested contrast; Bodoni/Jost stay; no tiny in-scene lettering |
| Trademark/IP from the GTA VI reference | Mood only; original set, symbols and audio; no Rockstar assets; `ASSETS.md` provenance |
| Phone performance and heat | 3D desktop only; 2D fallback on mobile and low tier; 30 fps idle, stop when hidden |
| Hotspots mis-click or drift | Small pick list, DOM equivalents with real links, anchors updated every frame |
| Monitor becomes a wall of text | Four cycling channels, one idea per channel, links for markets |
| Scope grows into a walkable world | One fixed shot; camera parallax only; no free movement in v1 |

---

## 11. Open questions

1. How many slot cabinets: three in an arc (recommended) or one hero cabinet?
2. Should Crazy Time and Poker signs be clickable hotspots or just set dressing?
3. Monitor cycle time: 8 s recommended — fast enough to see all channels in a visit, slow enough to read.
4. Should the 2D game cards remain *below* the 3D scene on desktop, or be replaced entirely by the room?
5. Lobby synth pad on by default after first click, or strictly opt-in via the mute control?
