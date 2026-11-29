# Esqueleto Explosivo — implementation plan

An original 5×5 cluster/avalanche slot for Legacy Casino, inspired by the
**mechanics** of Thunderkick's *Esqueleto Explosivo 3* (cluster pays, exploding
cascades, a rising multiplier, exploding wilds, free spins with retriggers and an
ante bet). It **replaces Legacy Reels** as the group's slot game.

> **IP boundary:** *Esqueleto Explosivo 3* and its name are trademarks of
> Thunderkick AB. By group decision our game is also called **Esqueleto
> Explosivo** — only the name is shared. All symbols, artwork, sound, set and
> code are original; no Thunderkick files, logo, music or character designs are
> copied. This is a private friend-group app: if it is ever published beyond
> the group, rename it before release. `ASSETS.md` records the provenance of
> every third-party asset.

This plan sits on top of [PLAN-3D.md](PLAN-3D.md) (engine, look, milestones) and
[PLAN.md](PLAN.md) (product rules, economy). Those documents change as listed in
§11.

---

## 1. Decisions

| Decision | Choice |
| :--- | :--- |
| Scope | Original game, same core mechanics. No licensed assets, no cloned branding. |
| Placement | Replace Legacy Reels everywhere: lobby card, route, store, view, mock data. No fifth game card. |
| Route | Keep `/games/slots` so existing links keep working; `/games/explosivo` can alias it later. |
| Name | **Esqueleto Explosivo**, chosen by group decision (internal key `explosivo`). Same name as the commercial game — see the IP note above. |
| RTP | 96.0–96.5% combined, matching PLAN.md §7.3, not the original's 94.22%. |
| Max exposure | 2,000× stake, the PLAN.md payout ceiling (not the original's 7,500×). |
| First playable | Everything: clusters, avalanches, multiplier, exploding wilds, free spins + retriggers, ante bet. |
| Feature buy | Added in the same shape as the source game's Feature Buy: the purchase plays a spin that lands the scatters, then the bonus starts. Priced at 93.4× stake from our own calibration so its return is ~96.3%, not a positive-EV shortcut. |
| Engine | Follow PLAN-3D.md: one three.js renderer, one scene, DOM HUD, outcome-first stage channel. |

### 1.1 Reference facts about the source game

From Thunderkick's own page: 5×5 video slot, Cluster Pay with 5+ adjacent
symbols, the "Avalanche" cascade mechanic, "Explosivo Wilds", "Mucho
Multipliers", a Free Spins bonus with retriggers, and an ante-bet option.
RTP 94.22%, high volatility, 7,500× max exposure. Those figures are **not**
copied; ours are in §2.4.

Further research (2026-11-28, for the skin and the feature buy):

- [Thunderkick — Esqueleto Explosivo 3](https://www.thunderkick.com/games/esqueleto-explosivo-3/):
  Day of the Dead fiesta, 5×5 cluster pay, avalanches, exploding wilds,
  Mucho Multipliers, Bonus Game with free spins and retriggers. The sequel
  advertises **Feature Buy** — "hop straight in" (Thunderkick's
  *Esqueleto Explosivo 2 – Reborn*).
- [OLBG — Esqueleto Explosivo 3 review](https://www.olbg.com/slots/games/esqueleto-explosivo-3):
  the commercial bonus costs **75× the bet** and its multiplier ladder reaches
  1,024× in the feature. Those numbers are calibrated for that game; ours are not.
- [Correct Casinos — Esqueleto Explosivo 3](https://www.correctcasinos.com/slots/esqueleto-explosivo-3/):
  Feature Buy at 75× "triggers a spin that grants access to the Bonus Game" —
  which is why our bought round now plays a scatter spin before the feature (§2.7).
- [Stake — Esqueleto Explosivo 2](https://stake.com/casino/games/thunderkick-esqueleto-explosivo-2-tk):
  3/4/5 scatters award 10/12/14 free spins; scatters and wild collection matter
  during the feature. We keep our simpler 3+ → 10, 2+ → 5 retrigger contract (§2.4).
- Thunderkick describes the cast as a "band of bony musicians" and the game was
  shortlisted for a soundtrack award. We do **not** copy or trace its artwork or
  music. The layout follows its look (glossy skulls stacked without tiles, each
  colour with one prop, a lady as the wild, headless musicians on barrels
  carrying the columns, a night village), drawn by us, with an original
  synthesised ranchera (`src/audio/fiesta.ts`) and a mariachi call
  (`skull-chorus`) when a cluster of the top symbol bursts.

**Adaptation:** the scene now wears an original Día de Muertos night skin
(violet sky, lit town, papel picado, marigolds) and original synthesized fiesta
SFX; no commercial artwork, logo, music or character design is used. The feature
buy is priced from our recorded feature mean (§2.7), not copied from the source.

---

## 2. Game rules (pure, in `src/shared/explosivo/`)

No Vue, no three.js, no `Math.random()` inside this folder. A spin is a pure
function of an injected RNG, the bet and the config. This is the single source
the 2D fallback, the 3D scene and a future server will share.

### 2.1 Grid and clusters

- 5 columns × 5 rows, filled from per-symbol weighted virtual strips.
- A win is a connected group of **5 or more identical symbols**, connected by
  orthogonal adjacency. Wilds substitute for any symbol when forming a group.
- Paytable is by group size (5,6,7,8,9,10,12,15,18,20,25) in multiples of
  stake; a size between two listed bands pays the lower band (11 pays as 10).
  Scatters and the wild itself are not paid as a group. *(C1: sizes 3 and 4 were
  dropped — the minimum cluster is 5. Pays are multiples of 0.1× and stakes are
  multiples of 20, so every win and the ante are whole chips.)*
- Multiple clusters in one grid all pay and all explode together.

### 2.2 Avalanche and multiplier

- Winning symbols are removed; remaining tiles fall down within their column;
  new tiles are drawn from the top until the grid is full.
- The cascade counter starts at 1 and increments after every winning resolution.
- Multiplier ladder (v1 config): `1, 2, 3, 5, 10, 20, 32` for the base game;
  free spins continue `50, 100, 250`. The ladder and weights are data, not code.
  The last entry repeats once reached. *(C1: tiles are drawn independently from
  per-column integer weight tables — "virtual strips" without a stop index, so a
  refill needs no strip cursor.)*
- A cascade ends when a filled grid has no winning cluster. Total win =
  Σ(cluster pay × multiplier at that cascade), capped at 2,000× stake.

### 2.3 Exploding wilds

Symbol ids (`calavera`, `candle`, …) predate the characters; on screen
`calavera` is El Bigotes, the blue moustache (`SYMBOLS` in `config.ts`).

- A cluster containing the "calavera" symbol leaves behind a Wild at one of its
  positions (chosen by the RNG, seeded and recorded in the outcome).
  *(C1: "calavera" is the sugar-skull top pay symbol. Clusters are made of one
  symbol plus wilds, so this means every winning **calavera cluster** leaves one
  Wild at an RNG-chosen cell of that cluster; the Wild then falls with the
  avalanche like any tile. Two calavera clusters can never share a cell, so two
  wilds never collide. Wilds can also land from the strips at a low weight.)*
- The **Explosivo Wild** also raises the next cascade's multiplier by one extra
  step. It persists until it is part of a later win or the spin ends.
- Wild behaviour and its multiplier bonus are config flags, so calibration can
  switch it off without touching scene code. *(C1: the bonus is +1 ladder step per
  wild created, applied to the next resolution only.)*

### 2.4 Free spins, ante bet, caps

- 3+ scatter symbols anywhere trigger 10 free spins. 2+ scatters during the
  feature retrigger 5 more, capped at 50 total.
- Free spins are charged no stake; their multiplier ladder does **not** reset
  between spins, until the 250× cap.
- Ante bet: toggle costs +25% stake and raises the scatter weight in the strips.
- Calibration target: 96.0–96.5% RTP over base + feature, verified by a seeded
  Monte Carlo test with at least 200,000 spins. Any config change requires the
  test to be re-run and updated in the same PR. *(C1: 200k spins cannot verify
  this band — see §2.6 for how it is established and what the test checks.)*
- *(C1 resolutions)* The 2,000× cap applies to a **round**: the paid spin plus
  every free spin it leads to. Reaching it ends the round at once (remaining
  cascades and free spins are dropped) and pays exactly 2,000×. Scatters are
  counted on the grid at rest when a spin ends (they never explode, so this is
  the most that showed). The feature starts at ×1 on the free ladder and the
  index carries from one free spin to the next. The retrigger cap of 50 counts
  every free spin awarded in the round, the first 10 included. Free spins use
  their own weight table (more wilds, fewer scatters). The ante raises the base
  scatter weight only, and **both stakes** are calibrated into the band
  (RTP = return ÷ 1.25 stake with the ante).

### 2.5 Module layout

```
src/shared/explosivo/
  types.ts         # SymbolId, Grid ([col][row], row 0 at top), Cluster, CascadeStep, SpinOutcome, RoundOutcome
  config.ts        # EXPLOSIVO_CONFIG: symbols, weights, paytable, ladder, wilds, free spins, ante, caps, bet levels; configFingerprint()
  rng.ts           # re-exports src/shared/rng.ts (one RNG module for every game: seeded mulberry32 + Web Crypto)
  evaluate.ts      # createEngine(): findClusters(), one spin with avalanche on a flat Int8Array (fast) or recorded
  spin.ts          # spin(rng, params): RoundOutcome — the only public entry; simulateRound/simulateFeature for maths
  events.ts        # SpinEvent union, ExplosivoSnapshot, roundEvents(outcome, startedAt)
  calibration.ts   # recorded calibration run: fingerprint, RTP, 95% CI, components
  index.ts         # public surface
  spin.test.ts     # clusters, avalanche replay, wilds, free spins, ante, cap, chips, RTP regression
  events.test.ts   # event grammar and totals
```

`RoundOutcome` carries everything the presenter needs: every spin's landed and
final grid, every cascade's clusters, removed cells, wilds, holes, falls,
entries and multiplier, scatters, free spins awarded, total win and the seed
(when seeded). The scene never recomputes any of it.

### 2.6 Calibration and verification (C1)

There is no exact enumeration for cascades, so the RTP is established by Monte
Carlo — but a plain 200,000-spin run is far too small: one round has a standard
deviation of about 17× stake (the feature averages ~89× with σ ≈ 230×), so a
200k-round estimate has a 95% interval of about **±7.4 points**. It cannot tell
90% from 103%.

Method (scratchpad script, 8 worker threads, xoshiro128** streams):
stratified estimate `RTP = (E[B] + P(T)·E[F]) / cost`, where `B` is the paid
spin's win, `T` the trigger and `F` the feature win (each feature starts from a
recorded triggering spin's win, so the round cap is exact). The variance is
`Var(B + E[F]·T)/n + P(T)²·Var(F)/m`. Knobs: the paytable shape is set by hand;
the free-spin wild weight sets the feature value and the ante scatter weight
the ante trigger rate.

**Status (2026-11-28): calibrated; both 95% intervals lie inside 96.0–96.5%.**
Config fingerprint `cb5524c2` (free wild weight 3275, ante scatter weight 1903),
recorded in `src/shared/explosivo/calibration.ts`. 8 workers; base 4×10⁸ paid
spins + 1.6×10⁷ features (188 s), ante 3×10⁸ + 1.6×10⁷ (153 s):

| Stake | RTP | 95% CI | Paid spin (of cost) | Feature (of cost) | Trigger | Hit rate |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| base | 96.30% | 96.22–96.38% | 54.8% | 41.5% | 1 in 216 | 28.5% |
| ante (1.25× cost) | 96.27% | 96.18–96.37% | 43.2% | 53.1% | 1 in 135 | 28.2% |

Feature: mean 89.7×, SD 230×, 0.32% of features hit the 2,000× cap, 10.4 free
spins on average. SD of one full round is about 17×, so a plain 200k-round
simulation has a 95% interval of about ±7.4 points: it cannot verify the band.
An earlier run (fingerprint `b304fbcd`) measured base 95.96% and ante 96.39%
[96.29–96.49]; the free wild and ante scatter weights were then adjusted.

The committed test (`spin.test.ts`, ~3 s) does **not** claim to verify the band.
It (1) fails if `configFingerprint()` differs from the recorded calibration, so
any config change forces a recalibration; (2) asserts the recorded 95% interval
lies inside 96.0–96.5% for both stakes; (3) re-measures the paid-spin value and
trigger rate (200k seeded spins per stake) and the feature value (15k seeded
features) and requires each to match the record within 4.5 standard errors;
(4) runs 200k seeded full rounds as a smoke test and asserts no round pays more
than 2,000×.

### 2.7 Feature buy

`bonusBuy.costMultiplier = 93.4` chips per stake, buying `bonusBuy.award = 10`
free spins (same 50-total cap and retriggers as an earned feature). As in the
source game's Feature Buy, the purchase plays **one spin that lands at least three
scatters and hands over the bonus**, then the free spins run. The engine tops the
first drop up to three scatters, so they take part in the avalanches like any
other tile and the trigger shown is the trigger decided. The price is
`(CALIBRATION.buyTriggerSpin + CALIBRATION.featureMean) / 0.963 ≈ 93.4`
(trigger spin 0.2628 stakes over 2×10⁷ spins), so the bought round returns ~96.3%
and cannot be farmed for free chips. The round keeps the 2,000× cap, including
the trigger spin's win.
`buyBonus()` in `spin.ts` is the single decision entry; the store debits the
price, settles once, and presents the same event stream as any other round.
Because the price is checked against the recorded feature mean in `spin.test.ts`,
`bonusBuy` is excluded from `configFingerprint()` (it cannot change base/ante RTP).

## 3. Store and outcome-first wiring

- Replace `src/stores/slots.ts` with `src/stores/explosivo.ts`; keep the store id
  `slots` so router/meta and existing save state do not break. Delete the old
  `SLOT_SYMBOLS` mock data and the old `SlotsView.vue` implementation.
- Pinia store owns truth: `bet`, `ante`, `grid`, `multiplier`, `freeSpins`,
  `phase`, `outcome`, `spins`, and session balance via `useSessionStore()`.
- On spin: `spin()` from §2.5 decides the result; the ledger delta is applied
  immediately (bet debit, win credit, activity event) and the full `Outcome` is
  sent through a `StageChannel<SpinEvent>` from `src/shared/stage.ts`.
- Add `visibleBalance` + `revealPending()` to the session store: mutations update
  `balance` (truth) but the HUD reads `visibleBalance` until the director
  resolves `play()`. The game store calls `revealPending()` after the await.
  Other game stores migrate to this in M0; Explosivo is the first consumer.
- Events: `SPIN_START`, `CASCADE`, `WILD`, `FREE_SPINS`, `RESULT`. Each carries
  `roundId`, `startedAt` and the outcome slice, so a late joiner seeks with
  `startOffsetMs = serverNow - startedAt` (PLAN-3D.md §4.4).
- With no presenter attached, `play()` resolves immediately — unit tests and
  the 2D fallback work unchanged.

**As built (C1)** — `src/stores/explosivo.ts`, types from `src/shared/explosivo/`:

- One `spin()` decides the **whole round** (paid spin + all free spins), so the
  cap and the ledger settle once. Debit is visible at once; the win goes through
  `applyDelta(win, label, { defer: 'explosivo' })` and `revealPending('explosivo')`
  runs in a `finally` after the last event, so a skip, a route change (the
  presenter detaching calls `channel.skip()`) or a failing presenter can never
  leave a win hidden. `visibleBalance` is a computed `balance − held deltas`, so
  other games' plain `applyDelta` calls are unaffected.
- Added a sixth event, **`DROP`**: per step the order is `CASCADE` (clusters
  explode, win added) → `WILD` (only when wilds are created) → `DROP` (falls,
  entries, meter advances). Splitting the drop out gives the wild its own beat
  and gives presenters clean seek boundaries. Full grammar:
  `(SPIN_START (CASCADE WILD? DROP)* FREE_SPINS? RESULT)+`, the last `RESULT`
  has `roundComplete: true`. The whole round is queued at once, so one
  `channel.skip()` drops all of it.
- Store surface: `channel: StageChannel<SpinEvent>` (markRaw), `snapshot:
  ComputedRef<ExplosivoSnapshot>` (final resting state, already final while
  presenting), `shown` (HUD values that follow the presentation event by event:
  grid, multiplier, ladder index, free spins left, round win, result),
  `announcement` (aria-live text, set after the presentation), `bet`, `ante`,
  `cost`, `canSpin`, `presenting`, `spin()`, `skip()`, `setBet()`, `setAnte()`,
  `setRng()` (tests/lab only).

---

## 4. 3D scene

`src/three/games/explosivo/ExplosivoScene.ts` implements `GameScene<Snapshot, SpinEvent>`
from `src/three/core/types.ts`. It depends on M1 (engine/look lab) and on the
M2 cabinet kit; it **is** the M2 look-approval scene, not a second slot scene.

- **Set:** the lobby's retrowave hall (PLAN-3D.md §7.1, "Art direction").
  - Black lacquer and chrome, a striped sunset crown and a calavera medallion
    etched in cyan neon.
  - Magenta light boxes and cyan marquee LEDs.
  - Sugar-skull symbols with one art source for 3D and 2D
    (`src/shared/explosivo/skullArt.ts`). No third-party characters or motifs.
- **Band:** five headless skeleton musicians stand on barrels, one per column, so
  each stack of skulls sits on a pair of shoulders. In the slot room the cabinet
  window runs from the grid down to the barrels over one painted night village
  (`shared/explosivo/villageArt.ts`, also behind the 2D board), with the ladder
  as large outlined numbers in front. The lobby cabinet keeps its square window.
  One skinned mesh in two draw calls. They groove while idle, jump when their
  column wins, and all join in for free spins and wins. Reduced motion holds the
  rest pose.
- **Grid kit:** new `src/three/kit/tileGrid.ts` — 25 instanced cut-out symbols
  (no tile bodies; lower rows overlap upper ones) with an original symbol atlas, a per-column drop rig and a removal mask. This replaces
  the five drums of the old slot spec; the cabinet, glass, deck, chips and post
  settings are reused from M2.
- **Timelines (GSAP, seekable, abortable):**
  1. button/lever → grid blur and fast drop;
  2. each winning cluster: outline pulse → explosion particles → tiles fall →
     multiplier meter advances;
  3. Explosivo Wild creation: gold flash and a new tile with the wild face;
  4. 3+ scatters: marquee takeover, room light shift, free-spins counter;
  5. result: counter rolls up; big win adds coin burst and a slow camera push.
- **Cameras:** landscape three-quarter cabinet view; portrait crops to grid and
  button deck. Anchors: multiplier, free spins, win, bet. `emit()` cues the HUD
  for big wins.
- **Idle:** marquee chase, flag sway, soft marigold pulse; no outcome randomness.
- **Reduced motion / sync:** jump to the final grid with a short cross-fade, no
  particles or camera move; every timeline honours `options.signal`.
- **Disposal:** every geometry, material and texture created by the scene is
  disposed in `dispose()` (CLAUDE.md rule).

### 4.1 2D fallback

The DOM view uses the same `Outcome` and original SVG symbols (no emoji, no
brand art). It is the WebGL2-less path and the screenshot-diff reference for the
3D scene. It must land with C1 so the game is playable before the engine exists.

---

## 5. HUD, audio and accessibility

- DOM overlay only: bet chips, ante toggle, spin, multiplier meter, free-spins
  badge, win counter, paytable drawer, mute and "skip animation". Canvas is
  `aria-hidden`; all controls keyboard-operable with visible focus.
- `aria-live="polite"` announces the final win after the director resolves, not
  while the cascade is playing. A free spins award or retrigger is the exception:
  it is announced as its event starts.
- Free spins have two cues (`src/components/slots/`): a large alert over the board
  for the length of the `FREE_SPINS` event, and a counter ("N left", "Spin 3 of
  10", "Last spin") beside the cabinet, or above the controls on tall screens,
  from the award until the round settles. On phones it takes the place of the bet
  controls, which are disabled then.
- Original Web Audio cues: maracas/tambor-lite clicks for drops, a pop with a
  bony clatter and brass stab for a cluster (`skull-burst`, a step higher with
  each cascade), a low boom for an exploding wild, a rising figure for free
  spins. No samples from the commercial game; audio starts after a user gesture
  and has a visible mute (PLAN-3D.md §9).
- Voices (`src/audio/gritos.ts`, our own formant synthesis): a shout per cascade
  that grows with the chain (¡Eh!, ¡Olé!, ¡Órale!, ¡Ajúa!), the lady's ¡Ay! on a
  wild, ¡Ay ay ay! on a free-spins award, ¡Ajúa! on a big win and laughter on a
  huge one. They count as effects, not music.
- The HUD has a music switch beside the sound switch; it mutes the ranchera only
  and is remembered.
- Music (`fiesta-loop`): the band's ranchera plays while a round is on, carries on
  for five seconds so back-to-back spins do not restart it, and runs faster and
  higher in free spins. It is rendered once, while the room loads.
- No flashes faster than three per second; `prefers-reduced-motion` shortens all
  sequences (PLAN-3D.md §9).

---

## 6. Assets and licences

| Asset | Source |
| :--- | :--- |
| Symbols (six sugar-skull characters, Explosivo Wild, piñata scatter) | Our own path data, baked into the 3D atlas and drawn as SVG in 2D |
| Skeleton band and music | Modelled, drawn and synthesised in code |
| Cabinet engraving, grid frame, chips | Generated in TypeScript or checked-in `bpy` scripts, same as PLAN-3D.md §6 |
| Textures | CC0 (ambientCG / Poly Haven), listed in `ASSETS.md` |
| Sound | Web Audio synthesis, listed in `ASSETS.md` |

No third-party artwork, logo or music. The game name is kept by group decision
(see the IP note at the top); every visual and audio asset is ours. Add
`ASSETS.md` with source and licence of every file before the look-approval gate.

---

## 7. Testing

| Check | Method |
| :--- | :--- |
| Cluster detection | All adjacency cases: 4/5/6 tiles, diagonal-only (no win), wild substitution, overlapping groups |
| Avalanche | Every cascade step reproduces the recorded outcome; no duplicate tiles; grid always full at rest |
| Wilds | Placement is in-cluster, seed-reproducible, multiplier bonus applies once |
| Free spins | 3 scatters trigger 10, 2 retrigger 5, cap 50, no stake charged |
| Ante bet | +25% debit, scatter frequency measurably higher under the same seed set |
| Economy | 200k-spin Monte Carlo: RTP 96.0–96.5%, max single win ≤2,000×, no negative balance |
| Director | `play()` seek, abort, route change mid-cascade, late join, reduced motion |
| Visual | `/lab` route with fixed clock + seed; screenshots for landscape, portrait and each quality tier |
| Budgets | `renderer.info` draw calls/triangles and per-scene download ≤4 MB compressed |
| Leaks | 20 route switches return geometry/texture counts to baseline |
| Devices | Desktop, iPhone, mid-range Android before the gate closes |

---

## 8. Milestones

Day figures are estimates for focused work. C1 can start as soon as M0's
outcome-first stage channel exists; C2 depends on M1 and the M2 cabinet kit.

| # | Milestone | Done when | Days |
| :--- | :--- | :--- | :--- |
| C0 | Name, IP review, config contract, `ASSETS.md` skeleton | Name set to Esqueleto Explosivo by group decision; IP note recorded; config contract locked | 1 |
| C1 | Pure rules + store + 2D fallback | Every §7 rules/economy test passes; game playable without WebGL; stage channel drives the result | 3–5 |
| C2 | 3D scene (this is PLAN-3D M2) | All timelines in §4 land every recorded outcome; seek/abort and `sync` work; **look approval gate** | 9–13 |
| C3 | HUD, original audio, a11y | DOM controls, ante toggle, paytable, aria-live, reduced motion, mute, skip | 3–4 |
| C4 | Validation | `/lab` screenshots, budgets, leak test, three-device pass | 2–3 |

**Schedule impact:** about 15–26 days, of which C1 overlaps M0/M1. Because the
new game replaces Legacy Reels, there is no second slot scene to build: M2 grows
by roughly 4–7 days over the simple 5×3 spec for avalanche, wilds, free spins
and ante bet, and M3/M4/M5 are unchanged.

### 8.1 Suggested order of work

1. C0 → decide name and lock the config shape.
2. C1 → `src/shared/explosivo/` first, then store, then 2D view. Do not start the
   scene until RTP and landing tests are green.
3. M1 engine/look lab in parallel with C1 (different files, no shared scene).
4. C2 → cabinet skin + tile grid + timelines, using M1's materials and lighting.
5. C3 → HUD/audio; C4 → validation; only then announce the game in the lobby.

---

## 9. Changes to existing documents and code

| File | Change |
| :--- | :--- |
| `PLAN.md` §7.3 | Replace the 5×3 / 20-payline spec with §2 above; keep 96.0–96.5% RTP and 2,000× cap |
| `PLAN.md` §11 | Slot phase done-when references the cascade rules and tests, not the old paytable |
| `PLAN-3D.md` §2 items 1–4 | Close by **removing** the old slot store/view, not by fixing them |
| `PLAN-3D.md` §7.1 | Replace the five-drum slot spec with §4; the grid kit supersedes the drum kit |
| `PLAN-3D.md` §11 | M2 becomes "Esqueleto Explosivo, complete"; add C0–C4 as sub-milestones |
| `PLAN-3D.md` §1.2 | Keep the four rooms; Explosivo is a cabinet variant in the slots room, not a fifth room |
| `CLAUDE.md` Layout | Add `src/shared/explosivo/`, `src/three/games/explosivo/`, `src/three/kit/tileGrid.ts` |
| `README.md` | Replace Legacy Reels descriptions and screenshot |
| `src/mock/data.ts` | Remove `SLOT_SYMBOLS`; add original explosivo symbol config under `src/shared/explosivo/config.ts` |
| `src/stores/session.ts` | Add `visibleBalance` / `revealPending()` for outcome-first display |
| `src/views/SlotsView.vue`, `src/stores/slots.ts` | Delete; new `ExplosivoView.vue` / `explosivo.ts` at the same route |

No backend change: the future server consumes the same `src/shared/explosivo/`
rules, with `crypto.randomInt` as the RNG and the outcome stored before the
stage event is broadcast.

---

## 10. Risks and mitigations

| Risk | Mitigation |
| :--- | :--- |
| IP/trademark infringement | Original name, symbols, sound and set; no copied art or marks; `ASSETS.md` provenance; C0 review before any scene work |
| Economy inflation from cascades and 250× free-spin ladder | Seeded Monte Carlo gate at 96%, 2,000× hard cap in both rules and ledger |
| Scope creep (wild variant, ante bet, extra bonuses) | All features are in v1 but each is a config flag; C1 tests each independently before C2 animates it |
| 25-tile grid + particles drops frames on phones | Instanced tiles, quality-tier particle counts, idle 30 fps, real-device pass at C4 |
| Fast cascades hide information | Skip button, short timelines, reduced-motion sync, final win announced in DOM |
| 2D fallback and 3D scene drift | Both consume the same `Outcome`; screenshot diff in `/lab` with a fixed seed |
| Players confused by the replaced game | Clear lobby copy, old name removed everywhere, one release note in the group chat |

---

## 11. Open questions

1. ~~Final group-facing name~~ — decided: **Esqueleto Explosivo** by group decision (C0; IP note above).
2. Keep `/games/slots` as the canonical route, or move to `/games/explosivo` with a redirect (§1).
3. Ante bet cost: +25% kept; the ante scatter weight is calibrated so the ante stake lands in the same band (§2.6).
4. Free-spin multiplier ladder ceiling: 250× is a starting value, not a promise. With the 2,000× round cap about 0.3% of features end at the cap (§2.6).
