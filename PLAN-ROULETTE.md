# Roulette — implementation notes (frontend mockup)

Roulette is the fifth room in the Legacy club. This document records the rules,
the exact arithmetic and the code layout so a backend can later take over the
same contract without changing the UI. Everything is play chips only.

## 1. Rules (researched, not invented)

American / double-zero roulette, the standard casino game:

- The wheel has **38 pockets**: 1–36 plus green `0` and `00`. Every pocket is
  equally likely; the order on the wheel does not change the odds.
- Colours: 1–10 and 19–28 odd = red, even = black; 11–18 and 29–36 odd = black,
  even = red. Both zeroes are green.
- Pocket order clockwise from `0` (the standard American sequence):
  `0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1,
  00, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2`.
- Bets and **total-return** multipliers (stake included, as in Crazy Time):

  | Bet | Covers | Pays | Return | House edge |
  | :-- | :-- | :-- | :-- | :-- |
  | Straight up | 1 pocket | 35:1 | 36× | 5.26% |
  | Split | 2 adjacent pockets | 17:1 | 18× | 5.26% |
  | Street | 3 in a row | 11:1 | 12× | 5.26% |
  | Corner | 2×2 block | 8:1 | 9× | 5.26% |
  | Six line | 2 rows | 5:1 | 6× | 5.26% |
  | Dozen / column | 12 numbers | 2:1 | 3× | 5.26% |
  | Red/black, odd/even, low/high | 18 numbers | 1:1 | 2× | 5.26% |
  | **First five** | `0, 00, 1, 2, 3` | 6:1 | 7× | **7.89%** |

  The zeroes lose every outside bet. The American first-five wager is the one
  bet with a worse edge — the UI says so in the rules drawer.

Sources consulted: [Wizard of Odds — Roulette rules and house edge](https://wizardofodds.com/games/roulette/basics/),
[Wikipedia — Roulette wheel number sequence and colours](https://en.wikipedia.org/wiki/Roulette#Roulette_wheel_number_sequence).

## 2. Math contract

`src/shared/roulette/rtp.ts` computes the exact return of a bet as
`covers.length × totalReturn / 38`. Every bet except the first five is
`36/38 = 94.74%`; the first five is `35/38 = 92.11%`. `rtp.test.ts` pins:

- 158 legal bets, each defined exactly once and generated from felt geometry
  (including 62 splits and 11 six lines; the zeros split as 0-00, 0-1, 0-2,
  00-2 and 00-3);
- an exhaustive pass over all 38 pockets placing one chip on every bet, asserting
  the exact total paid;
- a seeded simulation matching the table.

Changing a multiplier or adding a bet must update that test in the same PR.
Payouts are integer chips; `settleRound()` applies the ledger-level cap
(`MAX_PAYOUT_MULTIPLIER`) at settlement, not only in game code.

## 3. Code layout

| File | Role |
| :-- | :-- |
| `src/shared/roulette/config.ts` | Pockets, wheel order, colours, felt geometry, every bet and payout, timing. Single source for rules. |
| `src/shared/roulette/wheel.ts` | Landing angles, seeded jitter, spin plan and progress. Same seekable shape as `shared/crazytime/wheel.ts`. |
| `src/shared/roulette/resolve.ts` | Payload validation, round resolution, settlement. Demo, feed and (later) server use one resolver. |
| `src/shared/roulette/events.ts` | Stage events and snapshot. |
| `src/shared/roulette/feed.ts` | Mock realtime round publisher (`roulette:round:start`). |
| `src/stores/roulette.ts` | Truth: bets, phase, countdown, history, wallet debits/credits, activity. |
| `src/views/RouletteView.vue` | GameShell host; DOM felt with every bet as a button. |
| `src/components/fallback/Roulette2D.vue` | SVG wheel, presenter and no-WebGL fallback. |
| `src/three/games/roulette/` | 3D wheel, painted face and gsap timeline presenter. |

## 4. Presentation rules (inherited from `CLAUDE.md`)

- The store decides the outcome; the wheel is only a view of it. Angles are a
  pure function of elapsed time, so a late joiner seeks to the same frame.
- The winning pocket exists in the payload from the start but the DOM only names
  it in the `payout` event (never during `spinning`).
- Debits are immediate; wins use `applyDelta(..., { defer })` and are revealed
  only after the payout presentation resolves.
- Controls and result text stay in the DOM; the canvas is `aria-hidden`.
- `prefers-reduced-motion` jumps to the settled state; no spin animation.
- Audio: the spin uses quiet, tapering ball ticks and a soft landing coin. It
  deliberately does **not** use the looping `wheel-spin` air bed from Crazy Time —
  that sound is a bearing rumble and must be stopped explicitly if used.
- Wheel hardware: low chrome dividers between all 38 pockets in one
  `InstancedMesh`, a violet sunset medallion with a chrome hub ring, and a chrome
  ball. The scene keeps the flat enamel face for the numbers and adds real
  geometry for the detail (`detail.ts`).
- The room is the shared retrowave hall (`kit/retroHall`) with magenta and cyan
  neon under the rim and round the foot. In the lobby the wheel stands front and
  centre, below the Crazy Time wheel.
- The felt lies across the screen on wide layouts (3 on the top row, zeros at the
  left, 2:1 at the right) and stands upright on phones.
- Ball animation (reference: slow-motion live-roulette footage and the standard
  description of the spin): the ball is launched **against** the wheel's rotation,
  runs the outer rim with a small vertical chatter while losing momentum, then
  leaves the rim and drops/bounces into the winning pocket. The landing place on
  the rim is seeded per round (`pointerFor(roundId)`) and is part of the spin
  (`planSpin`), so the wheel turns there continuously and the ball no longer always
  drops at the top (it stays within about 75 degrees of it, clear of the felt).
  The wheel's seeded `jitter` is kept separate from the ball's rest angle
  (`restingBallAngle`), so the pocket **centre** ends up under the ball and it can
  never sit on a fret.
  The ball itself (`shared/roulette/ball.ts`) is a real deterministic simulation in
  the rotor's frame, not a scripted curve: a fixed-step integrator gives it angular
  speed, rolling drag, height and vertical velocity. While fast it rides the outer
  rim above the raised metal **frets** (`detail.ts` in 3D, drawn lines in the 2D
  wheel); once the wheel has slowed it drops into the number ring, and every fret it
  strikes while low takes a real bite out of its angular speed — roughly a quarter of
  it per hit — and throws it back up in a hop of one to two ball diameters. The rebound
  is not uniform: each impact's restitution and hop are drawn from a seeded per-hit
  sequence, so a square hit sends the ball **backwards** one to two pockets like the
  slow-motion footage, while a glancing hit barely turns it and skips the next divider.
  The higher hops carry it over several dividers at a time, so it scatters three to five
  pockets around the ring, rattles, changes direction several times, and slows steadily
  until it settles. The launch speed is solved per round so the run ends on the decided
  pocket, and both views read the same sampled run, so a late joiner sees the identical
  frames. Fret strikes are also emitted as sound cues.
- When betting closes, the felt folds out of the way and the free stage band grows;
  the scene reads the new HUD insets and moves the camera in, so the wheel becomes
  the hero during the spin. It returns when the next betting window opens.
- Camera: a three-quarter overhead view (~60° above the table) — close to a bird's
  eye view of the pockets while still showing the rim and pedestal, not a flat
  plan view. The framing scales with the free HUD band.
- Colours come from tokens in `src/style.css`; scene colours from `palette.ts`.
  All geometry/materials/textures are tracked by `DisposeBag`.

## 5. Server handoff (later phases)

The backend should publish the same `RouletteRoundPayload` on
`roulette:round:start` and settle with `settleRound()` server-side with
`crypto.randomInt(38)` plus commit/reveal (PLAN.md §6). The client already
validates payloads, rejects duplicate round ids and accepts a `startAngle` for
late joiners. `GameKind` in the database blueprint gains `ROULETTE`; the ledger
uses the existing `BET_PLACED` / `GAME_PAYOUT` types.

## 6. Verification

```
npm run typecheck
npm test          # roulette wheel, resolver, RTP and store suites included
npm run build
node scripts/shot.mjs --url http://localhost:5173/games/roulette --out roulette.png
```
