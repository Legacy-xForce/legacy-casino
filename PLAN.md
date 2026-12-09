# Legacy Casino — master plan (single source)

Audience: LLM coding agents. This file replaces the former `PLAN.md`,
`PLAN-3D.md`, `PLAN-EXPLOSIVO.md`, `PLAN-ROULETTE.md` and `PLAN-LOBBY.md`.
Status verified against the code on **2026-12-04**: `main` @ `07e9037` plus an
uncommitted change to the roulette ball.

## 0. Agent protocol

- Order of reading: §S (status) → §R (what to do next) → the spec section the
  task points to.
- Spec sections (§1–§11) say what the product **should** be. §S says what
  **exists**. Where they disagree, do not silently pick one: see §D (known
  conflicts).
- Pure rules and config in `src/client/src/shared/` are the truth for numbers (weights,
  tables, timings). Do not copy numbers back from this file into code without
  checking the config.
- When a task in §R is finished: update its row in §R and in §S in the same
  change, with the evidence (test file or command).
- Never mark something done because code exists; the row's "done when" must hold.
- Status words: `DONE` (code + tests or measured), `PARTIAL`, `MISSING`,
  `UNVERIFIED` (needs a human, a device or a measurement with no record),
  `SUPERSEDED` (do not build).

## S. Status snapshot

One line: **the frontend is largely built and signs in through Legacy Auth; the server has sign-in checks, the ledger, fair rounds, a live connection, the slots, Crazy Time, roulette, blackjack, markets and poker, and is not deployed; the web app uses it only when `VITE_API_URL` is set.**

Checks run on 2026-12-05 on branch `feat/server-games`:

| Check | Result |
| :--- | :--- |
| `format:check`, `typecheck`, `build` | pass |
| `npm test` | 51 files, 501 tests pass, 1 skipped (`calibrate`, on demand); in `src/server/`, 147 pass |
| `npm run budget` | entry 118.3 of 130 kB gzip; largest lazy chunk 208.5 of 280 kB |
| `npm run a11y`, `npm run validate`, `src/server/scripts/smoke.sh` | pass |
| Browser walk, every route at 1440 and 360 px | no page errors or sideways scroll; its gaps (T-50 to T-54) are fixed |
| CI | `.github/workflows/ci.yml`, green on PR #2 and #3; `main` has no branch protection |

### S.1 Backend and ecosystem

`src/server/` (2026-12-05; `src/server/README.md`), checked by the CI job `server`:

| Item | Status | Evidence |
| :--- | :--- | :--- |
| Hono API, `/health`, OpenAPI + Scalar at `/api`, Docker image | DONE | `src/server/test/api.test.ts`, `src/server/scripts/smoke.sh` |
| PostgreSQL/Prisma, whole §9 schema as the first migration | DONE | CI compares migrations with the schema |
| Access token verification (JWKS, `at+jwt`, `aud`, scopes) | DONE | `src/server/test/auth.test.ts` |
| Ledger, idempotency, daily claim, streak, bailout, reconciliation, net worth, leaderboard | DONE | `src/server/test/ledger.test.ts`, `api.test.ts` |
| Back-channel logout, single-use socket tickets | DONE | `src/server/test/session.test.ts` |
| Commit–reveal RNG, round ledger, payout ceilings, write rate limit | DONE | `src/server/test/rounds.test.ts`, `rng.test.ts` |
| Socket.IO connection by ticket, rooms, intent checks, snapshot | DONE | `src/server/test/live.test.ts` |
| Slot rounds: `SPIN` intent, round record with revealed seed | DONE | `src/server/test/slots.test.ts` |
| Crazy Time server wheel: scheduler, bets, picks, payouts, late join | DONE | `src/server/test/crazytime.test.ts` |
| Roulette server wheel: bets, limits, payouts, late join | DONE | `src/server/test/roulette.test.ts` |
| Blackjack server table: seats, betting window, turns, insurance, splits, disconnects | DONE | `src/server/test/blackjack.test.ts` |
| Markets server: trading, price history, resolution, disputes, jury, admin fallback, chip flow report | DONE | `src/server/test/markets.test.ts` |
| Poker server tables: private hole cards, side pots, several tables, timers, sit-out, hand history | DONE | `src/server/test/poker.test.ts`, `src/client/src/stores/poker.server.test.ts` |
| Chat, group activity, presence (`src/server/src/social.ts`): chat as `CHAT_SEND`, activity read back from settled rounds, claims and markets (big win: one per member per 10 min), presence from live connections | DONE | `src/server/test/social.test.ts`, `src/client/src/stores/social.server.test.ts` |

MISSING: metrics, FCM, admin tools, deployment.

Sign-in (2026-12-05) is browser-only: code + PKCE as public client `casino-spa`
(`src/client/src/lib/auth/`, `src/client/src/stores/auth.ts`, `src/client/src/stores/auth.test.ts`), access token
in memory, refresh token in `localStorage`, refreshes serialized across tabs.
Every route needs a session unless `VITE_AUTH_DISABLED=true`. Checked end to end
against a local `legacy-auth`; `casino-spa` is enabled in production
(2026-12-05) and casino access is granted per user.

With `VITE_API_URL` set and sign-in on (`src/client/src/lib/api/`, `src/client/src/stores/account.ts`,
`account.test.ts`), balance, net worth, streak, daily claim, bailout, wallet
history, the leaderboard, slot rounds, Crazy Time, roulette, blackjack, markets and poker are the server's. Chat, activity and presence are the server's too. Seen end to end on 2026-12-05 with a local
`legacy-auth`, the server and the web app (real OIDC access tokens accepted; two
members; claim kept across a reload; server stopped shows a notice). Production
builds must set `VITE_API_URL`: a signed-in build without it refuses to start
(`serverMissing`, `src/client/src/main.ts`).

Realtime: one connection, opened by `src/client/src/stores/account.ts` (`src/client/src/lib/live/`);
`VITE_REALTIME_URL` is gone. With `VITE_AUTH_DISABLED=true` (UI work, CI browser
checks) there is no server, and `src/client/src/lib/realtime.ts`'s `MockSocket` plus the local
mock stores stand in. That is the only place mocks remain. Not yet seen in a
browser against a real server since the chat, activity and presence change
(2026-12-09): covered by `src/server/test/social.test.ts` and
`src/client/src/stores/social.server.test.ts`.

### S.2 Games (rules and local stores; the server decides when one is configured)

| Game | Rules `src/client/src/shared/` | Store | 2D | 3D | Gaps against spec |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Esqueleto Explosivo | DONE, calibrated | DONE | DONE | DONE | validation (S.4) |
| Roulette | DONE, exact RTP | DONE | DONE | DONE | none found in mock scope |
| Blackjack | DONE; edge 0.363% ± 0.005% (320M rounds), checked by seeded 1M-round test | DONE | DONE | DONE | no disconnect / auto-sit-out handling |
| Poker | DONE; exhaustive 5-card, side-pot matrix, redaction tests | DONE | DONE | DONE | server tables (T-21): disconnects and sit-out handled there |
| Crazy Time | DONE; exact RTP enumeration, all 8 spots 96.36–96.66% | DONE | DONE | DONE: wheel, top slot, set, four bonus rooms | look approval and real-device pass (T-32) |

### S.3 Product features (frontend)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| LMSR markets: pricing, buy/sell, limits, quorum, exclusions, dispute, jury vote, cancellation, comments, sparkline | DONE (in memory) | `src/client/src/shared/markets/`, `src/client/src/stores/markets.ts` |
| Markets: 48 h resolver fallback, admin resolve, resolution photo | DONE (mock) | `resolverAt` + tests; photo is a local object URL until the server stores it |
| Leaderboard by sell-now net worth, best multiplier, win rate | PARTIAL | others come from `src/client/src/mock/standings.ts` |
| Daily claim + streak | DONE (client mock) | Europe/Rome day, streak reset: `src/client/src/shared/economy.ts` + tests; claims are not persisted and the server must enforce them (T-13) |
| Bailout (100 chips at balance 0) | DONE (client mock) | once per Rome day; `economy.test.ts`, `stores/session.test.ts` |
| Activity feed, table chat | DONE | server's (`src/server/src/social.ts`); the browser announces nothing. Mock only with sign-in off (`stores/activity.test.ts`) |
| Shell: desktop rail, mobile bottom nav, wallet pill, social drawer, profile popover | DONE | `ProfileButton.vue` beside the chat button: identity, place, net worth, streak, account settings, logout |
| Profile pictures, animated included | PARTIAL | `AvatarImage.vue` (first frame held under reduced motion); only the signed-in member has one until a server provides the others' |
| Themes Synthwave / Midnight / Vaporwave | DONE | CSS blocks in `src/client/src/style.css`; contrast test `src/style.contrast.test.ts` |
| Single token source `src/client/src/shared/tokens.json` | DONE | `npm run tokens` writes `src/client/src/tokens.css`; `tokens.test.ts` refuses hex literals outside artwork |
| Accessibility: keyboard hotkeys, aria-live, reduced motion | PARTIAL | `npm run a11y` (axe, every route, desktop and phone) is clean and runs in CI; no manual screen-reader or open-panel audit |
| Haptics (`navigator.vibrate`) | DONE | `src/client/src/lib/haptics.ts` + test |
| PWA | MISSING | |
| Audio: synthesised SFX, music, voices, mute | DONE | `src/client/src/audio/`; final mix UNVERIFIED |

### S.4 3D engine and scenes

| Item | Status | Notes |
| :--- | :--- | :--- |
| M0 data-layer fixes (shuffled shoe, real split/double, per-user Crazy bets, interleaved wheel, landing on `winningSegment`) | DONE | covered by shared and store tests |
| M1 engine: stage, loop, quality tiers, look library, post, `/lab` | DONE | `src/client/src/three/README.md` |
| M2 Explosivo scene (C0–C3: rules, 2D, scene, HUD, audio) | DONE | look approval: no record |
| C4 validation: lab screenshots, budget assertions, leak test, three-device pass | PARTIAL | `src/client/scripts/validate.mjs`; three-device pass UNVERIFIED (T-32) |
| M3 Blackjack, M4 Poker | DONE | budgets recorded in §11.5, §11.7 |
| M5a Crazy Time wheel and top slot | DONE | two real clients UNVERIFIED |
| M5b four 3D bonus rooms | DONE | development builds have a debug panel that forces any result (`CrazyDebugPanel.vue`, `src/client/src/shared/crazytime/debug.ts`) |
| M6 lobby hall | DONE | five stations incl. roulette |
| M6 remaining pages restyle | DONE | retrowave |
| M6 performance + a11y pass on real devices | UNVERIFIED | |
| Entry bundle budget | DONE | 100.2 of 130 kB gzip (2026-12-05), `src/client/scripts/budget.mjs` (the old ~71 kB target predates the game stores) |
| Old `PLAN-LOBBY.md` neon arcade (fixed shot, 3 cabinets, 4-channel monitor, `src/client/src/shared/lobby/`, lobby synth pad) | SUPERSEDED | by the lobby hall, §11.3 |

## R. Roadmap — ordered

Work top to bottom inside a track. Tracks A → B are strictly ordered
(**Phase 0 is a hard gate: no server game code before ledger, auth and CI**).
Track F can run in parallel at any time. This ordering is a proposal made on
2026-12-04 from the old phase plan and the verified status.

### A. First: stabilise (small, unblocks everything)

| ID | Task | Done when |
| :--- | :--- | :--- |
| T-01 | ~~Land the roulette ball change~~ | DONE: commit `eabd5a4` |
| T-02 | CI on pull request | PARTIAL: `.github/workflows/ci.yml` (jobs `web` and `scenes`; Node from `.nvmrc`), first green run on PR #2. Left: a branch protection rule on `main` that requires it (repository owner) |
| T-03 | ~~Resolve D1 (Crazy Time RTP)~~ | DONE: real-table payouts and retuned tables; `src/client/src/shared/crazytime/rtp.test.ts` asserts 96–97% on all 8 spots |
| T-04 | ~~Resolve D2 (blackjack edge band)~~ | DONE: rules kept; `src/client/src/shared/blackjack/calibration.ts`, band 0.35–0.38% in `blackjack.test.ts` |

### B. Backend (the main missing work)

| ID | Task | Depends | Done when |
| :--- | :--- | :--- | :--- |
| T-10 | ~~`legacy-auth`: casino scope, `casino.read/write`, resource, `casino-spa` client (§2.1)~~ | — | DONE: `casino-spa` enabled in production 2026-12-05; members are granted one by one. Its back-channel logout URI is unset until the server is deployed |
| T-11 | ~~Server scaffold~~: Hono, TypeScript, Prisma + migrations (§9), `/health`, OpenAPI, Docker; `src/client/src/shared/` is imported by relative path through `src/server/src/shared.ts` and bundled | T-02 | DONE: `src/server/`, own `package.json`; CI job `server` (throwaway Postgres, tests, build, image smoke test) |
| T-12 | ~~Auth~~: JWKS verification, back-channel logout, socket tickets; SPA sign-in with browser-held tokens and serialized refresh (D6) | T-10, T-11 | DONE: `src/server/test/auth.test.ts`, `session.test.ts`, `src/client/src/stores/auth.test.ts`. At deployment: set `backchannel_logout_uri` on `casino-spa` |
| T-13 | Ledger, daily claim, streak, bailout, idempotency, `CHECK (balance >= 0)`, reconciliation, net worth | T-11 | DONE: `src/server/test/ledger.test.ts`, `api.test.ts`; Phase 0 exit also walked through the web app against a local `legacy-auth` (2026-12-05) |
| T-14 | ~~`Rng` + commit/reveal + ledger payout caps (§6)~~ | T-13 | DONE: a round verifies from its revealed seed and an over-cap settlement is voided (`src/server/test/rounds.test.ts`, `rng.test.ts`); writes are rate limited per member. Left to later tasks: socket intent limits (T-15), market trade limits (T-18) |
| T-15 | ~~Socket.IO rooms, snapshot endpoint, intent `seq`/`roundId` rejection (§8)~~ | T-12 | DONE: late join gets a snapshot, stale and duplicate intents rejected (`src/server/test/live.test.ts`). The web app connects from T-16 |
| T-16 | ~~Phase 1 — Slots server rounds~~ | T-14, T-15 | DONE: `SPIN` intent settles in one transaction and replays from its seed (`src/server/test/slots.test.ts`); calibration test green; played in a browser against a local `legacy-auth` and server (2026-12-05) |
| T-17 | ~~Phase 2 — Blackjack server tables, timers, disconnects~~ | T-15 | DONE: one server table, five seats, 15 s betting and turns, protected seats, auto sit-out (`src/server/test/blackjack.test.ts`, `src/client/src/stores/blackjack.server.test.ts`); two members played hands in a browser, one reloading and then leaving mid-hand (2026-12-05) |
| T-18 | ~~Phase 3 — Markets server, persisted price points, 48 h/admin fallback~~ | T-15 | DONE: markets, trades, price points, disputes, jury vote, 48 h creator/admin fallback and trade rate limits on the server; net worth matches the leaderboard (`src/server/test/markets.test.ts`, `src/client/src/stores/markets.server.test.ts`; two members in a browser 2026-12-05). The review is `node dist/flows.js`, due two weeks after members start trading in production (needs T-22) |
| T-19 | ~~Phase 4 — Crazy Time 24/7 scheduler~~ | T-15 | DONE: one server wheel, a round every 120 s; a restart voids the open round and the wheel goes on (`src/server/test/crazytime.test.ts`, `src/client/src/stores/crazyTime.server.test.ts`); played in a browser with two members, including a reload mid-spin and a server restart (2026-12-05) |
| T-20 | ~~Roulette server rounds (not in the original phases; shares T-19's scheduler)~~ | T-19 | DONE: one server wheel, a round every 45 s, settled with a seed committed before the bets (`src/server/test/roulette.test.ts`, `src/client/src/stores/roulette.server.test.ts`); played in a browser with two members, including a winner reloading mid-spin (2026-12-05) |
| T-21 | Phase 5 — Poker server | T-15 | 10-player all-in splits exactly; no hole-card leak; second table opens without config change; hand history. DONE 2026-12-05: `src/server/test/poker.test.ts`, `src/client/src/stores/poker.server.test.ts`, and a local two-member browser run (hand to showdown, no card leak, reload, sit-out and return, cash-out matching the ledger, history, second table) |
| T-22 | Deploy to `casino.legacy-group.tech`, DB container, backups (§10.3) | T-16 | healthcheck gates the deploy. Image: `.github/workflows/server-image.yml` publishes `ghcr.io/legacy-xforce/legacy-casino-server` from `main` and triggers Coolify. Left: API hostname, Coolify service and database, secrets, back-channel logout URI, `VITE_API_URL` |

### F. Frontend track (parallel)

| ID | Task | Priority | Done when |
| :--- | :--- | :--- | :--- |
| T-30 | 3D Crazy Time bonus rooms, one at a time: Coin Flip, Cash Hunt, Pachinko, Crazy Time (§11.6) | medium | each lands every possible result; tests per outcome. DONE (`rooms/*.test.ts` land every outcome; `validate` forces each bonus on every tier) |
| T-31 | Validation harness | DONE: `npm run validate` (every 3D route at three tiers and every bonus room: budgets, console errors, screenshots; 20 route switches with GPU memory and canvas counts), `npm run a11y` and `npm run budget`, green in CI on PR #2. Budgets are measured at 1280×800 only; asset-size budget covers `src/client/public/` only |
| T-32 | Real-device pass (desktop, iPhone, mid Android) and look approval | medium | results written into §S.4. Known: the slot at medium tier exceeds 150 draw calls in short landscape windows (156 at 844×390, 173 at 640×400; 138 at 1280×800) |
| T-33 | Disconnect / sit-out; poker buy-in range | with T-17 / T-21 | DONE: poker buy-in 40–200 BB and sit-out after three timed-out hands (`stores/tables.test.ts`); blackjack seats are protected for the hand and given up after two missed hands on the server (`src/server/test/blackjack.test.ts`). poker seats keep their stack, are acted for and sit out after three timed-out hands (`src/server/test/poker.test.ts`). DONE |
| T-34 | ~~Entry bundle~~ | DONE: 123 kB gzip (socket.io now loads only with `VITE_REALTIME_URL`); the rest is Vue, router, Pinia, and the game stores, engines and audio that must run outside their routes. `npm run budget` in CI (entry ≤130 kB, chunk ≤280 kB, `src/client/public/` ≤600 kB) |
| T-35 | ~~Token source file, remove non-artwork hex literals~~ | low-medium | contrast test reads generated CSS. DONE |
| T-36 | ~~axe pass, haptics~~ | low | axe clean. DONE (`src/client/scripts/a11y.mjs`, `lib/haptics.ts`) |
| T-37 | ~~Housekeeping~~ | DONE: `troika-three-text` and `stats-gl` removed; stills are WebP (5.7 MB → 0.4 MB); README updated |
| T-50 | ~~Not-found route~~ | high | DONE: `NotFoundView.vue` on any unmatched path |
| T-51 | ~~Say when a page fails to load~~ | high | DONE: router `onError` shows `LoadErrorNotice.vue` with reload; checked in a production preview by blocking a page chunk |
| T-52 | ~~Whole game titles at 360 px~~ | medium | DONE: all five measured clear of the controls at 360 and 390 px |
| T-53 | ~~Entry bundle headroom~~ | high, before T-12 | DONE: the lobby is a lazy route, entry 100.2 of 130 kB; `src/client/vite.config.ts` keeps three and post-processing in separate chunks |
| T-54 | ~~`/lab` out of production, tab titles~~ | low | DONE: lab is a development route; the title follows `meta.title` |
| T-55 | ~~Ready the client for server truth: member ids from the token (today every store uses `u-you`), an API client with loading and error states, connection and reconnect state, snapshot apply; blackjack, poker, slots, markets and the wallet decide outcomes in the browser~~ | with T-12 to T-21 | DONE 2026-12-06: the account id from the token is the member id in every store (no more `u-you` translation with a server; the mock cast keeps it), `account.link` says when the live connection is down and a notice shows it, and every watching store reads its snapshot again when the connection returns (`src/client/src/lib/live/client.test.ts`, `markets.server.test.ts`, `poker.server.test.ts`) |

### Z. Last

| ID | Task | Done when |
| :--- | :--- | :--- |
| T-40 | PWA shell | installable |
| T-41 | FCM: daily claim available, market resolved/disputed | works, can be disabled per device |
| T-42 | Admin tools, big-win rate limit, audit rows (Phase 6) | admin can void/refund; one big-win event per user per 10 min |
| T-43 | Post-v1: poker sit-and-go, ante experiment, optional rake; Redis when a second server process exists | — |

## D. Known conflicts (do not resolve silently)

| ID | Conflict |
| :--- | :--- |
| D1 | RESOLVED 2026-12-04 (owner): wins pay like the real table (multiplier:1, stake returned); the top slot spot reel got its own weights, Pachinko buckets and the Crazy Time wheel were retuned. See §7.2. |
| D2 | RESOLVED 2026-12-04 (owner): rules kept, target fixed to the measured edge. See §7.1. |
| D3 | RESOLVED (T-35): `src/client/src/tokens.test.ts` refuses hex literals outside artwork. |
| D4 | Crazy Time rounds: spec every 2 min, which the server runs (`CRAZY_ROUND_SECONDS`); the mock feed keeps 32 s. |
| D5 | RESOLVED 2026-12-05 (owner): the bailout looks at liquid chips only, so a member with none and held market shares can collect it (`canBailout`). |
| D6 | RESOLVED 2026-12-05 (owner): the sign-in session stays in the browser; the server does not store refresh tokens, it refuses signed-out sessions. |
| D7 | Blackjack shoe: spec reshuffles at 75%; the server shuffles six decks for every hand, so each round's seed can be revealed when it ends. The mock keeps the 75% shoe. |
| D8 | Poker rounds never reveal their seed: it would give up folded cards, which §7.4 mucks. The seed hash is still committed. |

---

# Specification

## 1. Overview

Real-time, mobile-first social casino and prediction-market app for the Legacy
friend group (~20 members), beside Legacy Calendar and Legacy Tracker, with
identity from **Legacy Auth (OIDC)**. **Play money only:** no deposits,
purchases, cash-out or real value.

Pillars: daily free chips; exact casino maths verified by tests; live
multiplayer and presence; LMSR prediction markets; clients render, the server
decides.

Non-goals (v1): real money, public sign-up, native apps (PWA instead), personal
API tokens, multi-server scaling.

## 2. Ecosystem integration

### 2.1 `legacy-auth` changes (other repo)

- Boolean `scopes.casino` on `User`, editable via `PATCH /admin/users/:id`, embedded in access tokens.
- OIDC scopes `casino.read`, `casino.write` in the `entitledResourceScopes` map (the app boolean grants both).
- Resource indicator `urn:legacy:casino`; token `aud` is plain `casino`.
- Public client `casino-spa` (code + PKCE S256), exact redirect URIs incl. Cloudflare Pages previews, post-logout URI, `backchannel_logout_uri` `https://casino.legacy-group.tech/auth/backchannel-logout`, `primary_resource: urn:legacy:casino`, `allowed_scopes: openid profile offline_access casino.read casino.write`. Seed disabled, enable with the app release.

### 2.2 Backend must enforce

- ES256 access tokens against JWKS: signature, `iss`, `aud ∋ casino`, scope `casino.read` for reads, `casino.write` for mutations (incl. claim and every bet). No legacy password tokens.
- Back-channel logout token: `typ: logout+jwt`, `iss`, `aud = casino-spa`, back-channel-logout `events` claim, no `nonce`; delete the session with that `sid`.
- The browser holds the tokens (owner decision, 2026-12-05; D6). It serializes refreshes across tabs (`src/client/src/lib/auth/lock.ts`). The server records signed-out sessions (`RevokedSession`) and refuses their access tokens.
- WebSocket auth by single-use ticket from `POST /api/v1/streams/ticket`; never a JWT in the handshake.

Inherited conventions: Prisma migrations only; `/health` healthcheck; generated
OpenAPI/Scalar; one token source; CI on every PR; no personal API tokens; local
dev never uses the production DB.

## 3. Stack and architecture

| Layer | Choice |
| :--- | :--- |
| API | Node 22, TypeScript, Hono |
| Realtime | Socket.IO |
| DB | PostgreSQL 17 + Prisma; `SELECT … FOR UPDATE`; append-only ledger |
| Scale-out | single process in v1; Redis adapter only when a second process exists |
| Web (exists) | Vue 3, Vite, Pinia, Tailwind 4 |
| 3D (exists) | `three` 0.187 pinned (postprocessing peer range < 0.188), `postprocessing`, `n8ao`, `gsap` (its own licence, not MIT), `WebGLRenderer`; no physics engine; assets generated in TypeScript |
| Audio (exists) | Web Audio synthesis |
| Push / PWA | FCM, Vite PWA plugin |

**Server authority:** randomness, state, turn order, bet acceptance, timers,
hand evaluation and settlement are server-side. Clients send intents (`BET`,
`HIT`, `FOLD`, `PICK_TILE`, `TRADE`) with `roundId` and monotonic `seq`; stale,
duplicate, out-of-turn and late intents are rejected. A reconnecting client
loads a snapshot.

## 4. UI and design system

- **Style:** retrowave across shell and pages ("the Legacy club after dark"). Jost only; wide capitals, chrome-sunset titles, sunset primary buttons, smoked panels with a neon top edge. (An earlier brass/Art Deco direction is SUPERSEDED.)
- **Themes:** Synthwave (default), Midnight, Vaporwave via `data-theme`. Themes style the HUD; scene colours come from `src/client/src/three/look/palette.ts` and do not follow themes.
- Single token source `src/client/src/shared/tokens.json`; `npm run tokens` writes `src/client/src/tokens.css` (themes, gradients, neon, `.neon-dress`). The contrast test reads that CSS and asserts WCAG AA. Hex literals belong only in artwork components.
- Shell: mobile top bar (wallet pill, claim badge) + bottom nav; desktop rail + stage + drawer/sidebar. Game routes are immersive (`GameShell`, `src/client/src/components/stage/hud/README.md`).
- Chip tray: chips add to the bet; Max, Undo, Clear, Rebet. Haptics only where supported.
- **Accessibility (required):** keyboard-operable actions with visible focus; `aria-live="polite"` for balances and results; timers in text; `prefers-reduced-motion` shortens or removes motion with identical outcomes; targets ≥44px; tabular numerals; never colour alone; no flashing above 3 Hz; no emoji as game art; no third-party brand artwork.

## 5. Economy and ledger

### 5.1 Ledger

- No balance change without an immutable `LedgerTransaction` written in the same DB transaction, storing `balanceAfter`.
- Unique idempotency key on every mutation (`roundId+userId+action`, `claimDate+type`).
- Multi-user settlement locks user rows in sorted id order.
- `CHECK (balance >= 0)`; a reconciliation job rebuilds balances from the ledger.
- Types: see `LedgerType` in §9. `MARKET_CANCEL_REFUND` is signed (negative = clawback). `MARKET_FEE` unused in v1.

### 5.2 Faucets and ranking

- Daily claim 1,000 chips once per Europe/Rome day, uniqueness by `DailyClaim`. Streak +100/day up to +500; a missed day resets.
- Bailout 100 chips once per Rome day when liquid balance is exactly 0.
- Leaderboard by net worth = balance + proceeds of selling every held market share now (never mark at last price). Also biggest multiplier and win rate.
- New chips: stipend + market subsidy; sink: house edge. Track chips in vs out, subsidy separately.

## 6. Randomness and security

- One server `Rng` over `crypto.randomInt()` / `randomBytes()`; tests inject a seeded one. Client-side interface already in `src/client/src/shared/rng.ts`.
- Commit–reveal: persist `sha256(seed + roundId)` at start, reveal seed at settlement.
- The **ledger layer** enforces per-round payout ceilings (default 2,000× stake; Crazy Time bonuses 20,000×) and voids violations.
- Rate-limit intents per socket and user; cap rapid market trades. A ceiling bounds what a bet wins (payout − stake), so a returned stake never trips it. The stream a seed decides is documented in `src/server/src/rng.ts`.

## 7. Games

### 7.1 Blackjack — `src/client/src/shared/blackjack/rules.ts`

6 decks, reshuffle at 75%; S17; blackjack 3:2; double any two; DAS; split to 4
hands; split aces one card each, one resplit; post-split 21 pays 1:1; no
surrender; dealer peeks; insurance 2:1; even money offered. 5 seats, bets
10–5,000. Flow: betting 15 s → deal → turns (15 s; timeout stands, never hits) →
dealer → payout. Disconnected seat is protected for the hand, auto-sits-out
after two missed hands, restored from snapshot. House edge with basic strategy,
insurance declined: **0.35–0.38%** of initial bets (measured 0.363%,
`calibration.ts`; a rules change needs a new run).

On the server (`src/server/src/games/blackjack.ts`) there is one table. Betting closes
early once everyone seated and connected has bet. Every hand is dealt from six
decks shuffled from its committed seed (D7), so there is no cut card. A seat
missing two hands (dealt without its bet, or a decision timed out) is given up, as
is one two minutes without a connection and nothing at stake.

### 7.2 Crazy Time — `src/client/src/shared/crazytime/`

- 54 segments: 1×21, 2×13, 5×7, 10×4, Coin Flip×4, Cash Hunt×2, Pachinko×2, Crazy Time×1; fixed interleaved order in config.
- A winning stake pays `multiplier`:1 **and comes back** (`payoutFor`): a 5 returns 6× the stake. Number spots pay 1, 2, 5, 10. Bonus and top-slot multipliers follow the same rule.
- Top slot: spot reel with its own weights (`TOP_SLOT_SPOTS`, solved per spot for the RTP target, not the wheel counts) + multiplier reel up to 50×; applies when the wheel result equals the top-slot spot (server comparison), to every backer, bonuses included.
- Betting 15 s. Rounds every 2 min, 24/7, durable round ids. On the server (`src/server/src/games/crazytime.ts`) bets open and the seed is committed together; between rounds the felt is closed. Pick bonuses that nobody backs do not wait.
- Bonuses: Coin Flip (two weighted sides, 50/50); Cash Hunt (108 tiles, 10 s pick, random default); Pachinko (buckets with DOUBLE/BONUS re-drops, max 10); Crazy Time (54-segment wheel with DOUBLE/TRIPLE, pick one of 3 flappers, max 10 re-spins; wheel counts 10×20, 15×13, 20×7, 25×4, 50×3, 100×2, 200×2, DOUBLE×2, TRIPLE×1). Cap 20,000×. Tables: `config.ts`.
- RTP target 96–97% per spot including top slot and bonus EV, asserted by exhaustive enumeration in `rtp.test.ts`. A table change must update it in the same PR.
- Payload: `{ roundId, seq, targetAngle/winningSegment, startedAt, durationMs, revealAt, topSlot, serverNow }`; clients derive angles, correct clock skew, seek on late join.
- A Pachinko "rescue drop" was prototyped and rejected (pushed return too high).
- Own wheel, logo and set: the name is another company's product; consider an in-group name.

### 7.3 Esqueleto Explosivo (slots) — `src/client/src/shared/explosivo/`

Replaces the former "Legacy Reels". Route `/games/slots`, store id `slots`.

**IP:** the name is shared with a Thunderkick AB game by group decision; every
symbol, artwork, sound and line of code is ours. Rename before any publication
beyond the group. Log provenance in `ASSETS.md`.

1. **Grid:** 5×5; clusters of 5+ orthogonally connected identical symbols; wilds substitute; paytable by size (5,6,7,8,9,10,12,15,18,20,25; in-between pays lower). Pays are multiples of 0.1× stake; stakes multiples of 20.
2. **Avalanche:** winners explode, tiles fall, new drawn from per-column weights; ladder 1,2,4,8,16,32; every spin (free ones too) starts at ×1.
3. **Wild:** every visible wild then explodes a 3×3 even without a win; spares the top three skulls (`calavera`, `guitar`, `trumpet`), wilds and scatters; each winning calavera cluster leaves one new wild. (Surviving wilds was tried and rejected: ~360% RTP.)
4. **Free spins:** 3/4/5 scatters → 10/12/14; 2+ during → +5; max 50. Every 3 exploded wilds in the feature = one meter level (max 5): ladder doubles (top ×1,024) and +1 spin; meter settles before retrigger. Ante +25% raises scatter weight. Round cap 2,000× (paid + free spins); hitting it ends the round.
5. **Feature buy:** 79.1× stake (`buyValue / 0.963`, bought round averages 76.22×, ~96.35% return). Plays one spin guaranteed ≥3 scatters, then the feature. `buyBonus()` in `spin.ts`.
6. **Calibration:** target 96.0–96.5% for both stakes. No exact enumeration; stratified Monte Carlo `RTP = (E[B] + P(T)·E[F]) / cost` (plain 200k runs are ±5 points, useless). Record in `calibration.ts`: fingerprint `8195c041`; base 96.27% (CI 96.20–96.34), ante 96.33% (96.24–96.41); trigger 1/196 and 1/121; hit rate ~29.5%; feature mean 78.2×, SD 147×, 0.085% hit cap. `spin.test.ts` checks fingerprint, recorded CI, seeded component re-measure and the cap. **Changing config or rules in `evaluate.ts`/`spin.ts` requires recalibration** (fingerprint covers config only). The calibration script was a scratchpad script and is not in the repo.
7. **Event grammar:** `(SPIN_START ((CASCADE BLAST? WILD? | BLAST) DROP)* UPGRADE? FREE_SPINS? RESULT)+`; last `RESULT` has `roundComplete`. One `spin()` decides the whole round; debit at once, win deferred via `applyDelta(…, { defer: 'explosivo' })`, `revealPending` in `finally`.
8. **Presentation:** Día de Muertos night skin in the retrowave hall; `tileGrid.ts`; five headless skeleton musicians on barrels; original ranchera and synthesised voices (`src/client/src/audio/`); music toggle separate from sound; free-spin alert, counter and meter banner; skip button; announce the win after presentation.
- Deliberately unlike the source game: our RTP, 2,000× cap, single ante option, own buy price.
- Open: keep `/games/slots` or add `/games/explosivo` alias.
- Research refs: thunderkick.com/games/esqueleto-explosivo-3, olbg.com and correctcasinos.com reviews.

### 7.4 No-Limit Hold'em — `src/client/src/shared/poker/`

10-handed cash tables, blinds 5/10, buy-in default 1,000 (min 40 BB, max 200 BB),
zero rake. Unlimited tables; auto-seat, create when all full; never more than 10
per hand. Standard streets; min-raise = last full raise; incomplete all-in does
not reopen; heads-up button = SB. Timer 10 s (15 s heads-up); auto check else
fold. Disconnected: stack reserved, auto-act up to three hands, then sit out.
Exact side pots; odd chip left of button. Hole cards never leave the server
before showdown; folded cards mucked. Post-v1: sit-and-go, ante, rake.
Server (`src/server/src/games/poker.ts`): buy-in and cash-out are ledger entries; seat
stacks are saved with each finished hand, so a restart mid-hand leaves them as
before it; chips on tables count in net worth; seed never published (D8).

### 7.5 Prediction markets (LMSR) — `src/client/src/shared/markets/`

- Designed for ~10 traders, so an automated maker always quotes (pari-mutuel and order book rejected).
- `C(q) = b·ln Σ e^{q_i/b}`; winning share pays 1 chip; spending `c` on `i` buys `b·ln((e^{c/b} − 1 + p_i)/p_i)` shares. `b = 700` (`lmsr.ts`). Yes/no from 50%: 50 chips → 53%, 200 → 62% (pays 355), 1,000 → 88% (pays 1,395).
- Log-sum-exp; shares `Decimal(14,6)`, prices `Decimal(8,6)`; whole-chip trades; **round against the trader**; 1–99% is a display clamp only.
- Maker loss ≤ `b·ln n`, funded by `HOUSE_SUBSIDY`. No fees.
- 2–6 outcomes; lock before the event; 2 open markets per creator; min trade 10; net position ≤1,000 (≤250 first 12 h); selling until lock; quorum 3 distinct bettors else cancel; resolver and excluded users cannot trade; excluded users cannot resolve.
- Resolution: winner + required note (photo optional) → 12 h pending; 2 bettor flags → disputed; jury = never traded, minus resolver (if <3, everyone but resolver); 24 h vote; tie or <3 votes cancels. Resolver idle 48 h → creator (if never traded) else admin.
- Cancel refunds **net spend**, clawing back profit up to current balance.
- UI: sparkline from persisted `MarketPricePoint`, quote before every trade, sell half/all, position value, comments.
- Tests: round trips, bounds, monotonicity, no single-trader profit, maker loss bound, large-q stability, settlement sums. Review `b`, limits, subsidy after two weeks live.
- Server (`src/server/src/markets.ts`): members see only their own trades and vote; a trade is refused if it would give less than quoted; settlement floors each holding as stored. The maker's subsidy is not a ledger entry of its own: it is each settled market's net ledger flow (`node dist/flows.js`). Result photos are not stored.

### 7.6 American roulette — `src/client/src/shared/roulette/`

- 38 pockets, order from 0: `0,28,9,26,30,11,7,20,32,17,5,22,34,15,3,24,36,13,1,00,27,10,25,29,12,8,19,31,18,6,21,33,16,4,23,35,14,2`. Red = odd in 1–10 and 19–28, even in 11–18 and 29–36.
- Total return: straight 36, split 18, street 12, corner 9, six line 6, dozen/column 3, even money 2, first five 7. RTP 36/38 on all except first five 35/38. 158 legal bets, pinned by `rtp.test.ts` (change bets/pays only with that test). Integer chips; `settleRound()` applies the cap.
- Sources: wizardofodds.com roulette basics; Wikipedia wheel sequence.
- Files: `config.ts`, `wheel.ts`, `resolve.ts`, `events.ts`, `feed.ts`, `ball.ts`; `src/client/src/stores/roulette.ts`; `RouletteView.vue`; `Roulette2D.vue`; `src/client/src/three/games/roulette/`.
- Presentation: winning pocket is named only at `payout`; no looping `wheel-spin` sound (quiet ticks + landing coin); felt folds away during the spin and the camera (~60°) moves in; felt horizontal on wide, vertical on phones.
- Ball (`ball.ts`): deterministic fixed-step simulation in the rotor frame, launched against rotation; rim run, then frets take speed and bounce it with seeded restitution (can go backwards); once slow, a damped spring settles it in the pocket centre; the finished run is rotated by whole pockets onto the decided number (nothing solved or nudged at the end); a run still moving at wheel stop is re-thrown from the same seeded sequence. Seeded rim landing position (`pointerFor`) within ~75° of top. 2D and 3D read the same samples.
- Server (`src/server/src/games/roulette.ts`): a round every 45 s (`ROULETTE_ROUND_SECONDS`), 20 s of bets, the pocket from the committed seed's stream (§ commit/reveal), published as `roulette:spin` (`src/client/src/shared/wheel.ts`); the client validates payloads, rejects duplicate ids and accepts `startAngle`.

## 8. API, realtime, observability

- Hono under `/api/v1`, typed schemas, OpenAPI from schemas (Scalar at `/api`, SPA `/docs`). Mutations need `casino.write`.
- Rooms `lobby`, `market:<id>`, `table:<id>`, `round:<id>`; only owned seats/positions; ack `{ ok, seq }` or error code; broadcasts serialized once per payload; `GET /api/v1/state/snapshot` replaces client state; round state mirrored into `GameRound.result` so restarts finish or void.
- `GET /health` → `{ status, version, uptime, activeRounds }` with DB check. JSON logs with `requestId`/`userId`/`roundId`, no balances or seeds. Minimal metrics.
- Admin (`role: admin`): pause resolution, void/refund round, inspect ledger, resolver fallback; each writes an audit row.
- FCM: only daily-claim-available and market-resolved/disputed; per-device opt-out; missing credentials skip silently.

## 9. Database schema blueprint (Prisma)

Constraints Prisma cannot express go into migrations. Money is `Decimal`.

```prisma
enum UserRole { USER ADMIN }
enum LedgerType {
  DAILY_CLAIM BAILOUT_CLAIM BET_PLACED GAME_PAYOUT BET_REFUND
  MARKET_BUY MARKET_SELL MARKET_SETTLEMENT MARKET_CANCEL_REFUND
  MARKET_FEE HOUSE_SUBSIDY
}
enum GameKind { BLACKJACK CRAZY_TIME SLOTS POKER ROULETTE }
enum RoundStatus { PENDING ACTIVE SETTLED VOID }
enum SeatStatus { ACTIVE SIT_OUT AWAY }
enum MarketStatus { OPEN LOCKED PENDING_SETTLEMENT DISPUTED RESOLVED CANCELLED }
enum TradeSide { BUY SELL }
enum DisputeStatus { OPEN VOTING RESOLVED }

model User {
  id              String   @id @default(uuid())
  oidcSub         String   @unique
  username        String
  displayName     String
  avatarUrl       String?
  role            UserRole @default(USER)
  active          Boolean  @default(true)
  balance         Decimal  @default(0) @db.Decimal(14, 2) // CHECK (balance >= 0)
  loginStreak     Int      @default(0)
  createdAt       DateTime @default(now())

  claims          DailyClaim[]
  transactions    LedgerTransaction[]
  bets            GameBet[]
  actions         GameAction[]
  seats           GameSeat[]
  positions       MarketPosition[]
  marketsCreated  PredictionMarket[] @relation("MarketCreator")
  marketsResolved PredictionMarket[] @relation("MarketResolver")
  marketTrades    MarketTrade[]
  disputes        MarketDispute[]
  votes           MarketVote[]
  comments        MarketComment[]
  activity        ActivityEvent[]
  messages        ChatMessage[]
  pushTokens      PushToken[]
}

model RevokedSession {
  sid       String   @id
  userSub   String
  revokedAt DateTime @default(now())
}

model DailyClaim {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  claimDate String   // Europe/Rome calendar date, YYYY-MM-DD
  type      LedgerType
  createdAt DateTime @default(now())

  @@unique([userId, claimDate, type])
}

model LedgerTransaction {
  id             String     @id @default(uuid())
  userId         String
  user           User       @relation(fields: [userId], references: [id])
  amount         Decimal    @db.Decimal(14, 2)
  type           LedgerType
  referenceType  String?    // GAME_ROUND, MARKET, SYSTEM
  referenceId    String?
  idempotencyKey String     @unique
  balanceAfter   Decimal    @db.Decimal(14, 2)
  createdAt      DateTime   @default(now())
  seq            BigInt     @default(autoincrement()) // per-member order

  @@index([userId, seq])
  @@index([referenceType, referenceId])
}

model GameTable {
  id        String    @id @default(uuid())
  kind      GameKind
  name      String
  config    Json      // blinds, seatCount (default 10), bet limits
  status    String    @default("OPEN")
  createdAt DateTime  @default(now())
  seats     GameSeat[]
  rounds    GameRound[]
}

model GameSeat {
  id          String     @id @default(uuid())
  tableId     String
  table       GameTable  @relation(fields: [tableId], references: [id], onDelete: Cascade)
  userId      String
  user        User       @relation(fields: [userId], references: [id])
  seatIndex   Int
  stack       Decimal    @default(0) @db.Decimal(14, 2) // poker table stakes
  status      SeatStatus @default(ACTIVE)
  connected   Boolean    @default(false)
  lastActionAt DateTime?

  @@unique([tableId, seatIndex])
  @@unique([tableId, userId])
}

model GameRound {
  id        String      @id @default(uuid())
  game      GameKind
  tableId   String?
  table     GameTable?  @relation(fields: [tableId], references: [id])
  status    RoundStatus
  seedHash  String
  seed      String?     // revealed at settlement
  result    Json?       // authoritative outcome, written once at reveal
  startedAt DateTime    @default(now())
  settledAt DateTime?
  bets      GameBet[]
  actions   GameAction[]

  @@index([game, status, startedAt])
}

model GameBet {
  id      String   @id @default(uuid())
  roundId String
  round   GameRound @relation(fields: [roundId], references: [id], onDelete: Cascade)
  userId  String
  user    User     @relation(fields: [userId], references: [id])
  betKey  String   // NUMBER_10, YES, FLOP_BET_1, ...
  amount  Decimal  @db.Decimal(14, 2)
  payout  Decimal  @default(0) @db.Decimal(14, 2)
  data    Json?
  createdAt DateTime @default(now())

  @@unique([roundId, userId, betKey])
  @@index([userId, createdAt])
}

model GameAction {
  id      String    @id @default(uuid())
  roundId String
  round   GameRound @relation(fields: [roundId], references: [id], onDelete: Cascade)
  userId  String
  user    User      @relation(fields: [userId], references: [id])
  seq     Int
  type    String    // HIT, FOLD, PICK_TILE, ...
  data    Json
  createdAt DateTime @default(now())

  @@unique([roundId, seq])
}

model PredictionMarket {
  id              String         @id @default(uuid())
  creatorId       String
  creator         User           @relation("MarketCreator", fields: [creatorId], references: [id])
  resolverId      String
  resolver        User           @relation("MarketResolver", fields: [resolverId], references: [id])
  question        String
  status          MarketStatus   @default(OPEN)
  liquidityParam  Decimal        @default(700) @db.Decimal(10, 2)
  excludedUserIds String[]       // may control the outcome, so may not trade
  resolutionNote  String?
  locksAt         DateTime
  resolvesAt      DateTime?
  settledAt       DateTime?
  winningOptionId String?
  cancellationReason String?
  createdAt       DateTime       @default(now())
  options         MarketOption[]
  positions       MarketPosition[]
  trades          MarketTrade[]
  disputes        MarketDispute[]
  comments        MarketComment[]
  pricePoints     MarketPricePoint[]

  @@index([status, locksAt])
}

model MarketOption {
  id           String           @id @default(uuid())
  marketId     String
  market       PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  label        String
  totalShares  Decimal           @default(0) @db.Decimal(14, 6)
  positions    MarketPosition[]
  pricePoints  MarketPricePoint[]
}

model MarketPosition {
  id       String        @id @default(uuid())
  userId   String
  user     User          @relation(fields: [userId], references: [id])
  marketId String
  market   PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  optionId String
  option   MarketOption  @relation(fields: [optionId], references: [id])
  shares   Decimal       @db.Decimal(14, 6)
  avgPrice Decimal       @db.Decimal(8, 6)

  @@unique([userId, optionId])
  @@index([marketId])
}

// Append-only. Position limits, the bettor quorum, dispute and jury eligibility
// and cancellation reversals are all derived from these rows.
model MarketTrade {
  id        String           @id @default(uuid())
  marketId  String
  market    PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  userId    String
  user      User             @relation(fields: [userId], references: [id])
  optionId  String
  side      TradeSide
  chips     Int              // paid on BUY, received on SELL
  shares    Decimal          @db.Decimal(14, 6)
  createdAt DateTime         @default(now())

  @@index([marketId, userId])
}

model MarketDispute {
  id         String         @id @default(uuid())
  marketId   String
  market     PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  flaggerId  String
  flagger    User           @relation(fields: [flaggerId], references: [id])
  status     DisputeStatus  @default(OPEN)
  createdAt  DateTime       @default(now())

  @@unique([marketId, flaggerId])
}

model MarketVote {
  id        String         @id @default(uuid())
  marketId  String
  market    PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  userId    String
  user      User           @relation(fields: [userId], references: [id])
  optionId  String
  createdAt DateTime       @default(now())

  @@unique([marketId, userId])
}

model MarketComment {
  id        String         @id @default(uuid())
  marketId  String
  market    PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  userId    String
  user      User           @relation(fields: [userId], references: [id])
  body      String
  createdAt DateTime       @default(now())
  editedAt  DateTime?
  deletedAt DateTime?

  @@index([marketId, createdAt])
}

model MarketPricePoint {
  id        String         @id @default(uuid())
  marketId  String
  market    PredictionMarket @relation(fields: [marketId], references: [id], onDelete: Cascade)
  optionId  String
  option    MarketOption   @relation(fields: [optionId], references: [id], onDelete: Cascade)
  price     Decimal        @db.Decimal(8, 6)
  createdAt DateTime       @default(now())

  @@index([marketId, createdAt])
}

model ActivityEvent {
  id        String   @id @default(uuid())
  userId    String?
  user      User?    @relation(fields: [userId], references: [id])
  kind      String   // BIG_WIN, MARKET_CREATED, CLAIM, ...
  payload   Json
  createdAt DateTime @default(now())

  @@index([createdAt])
}

model ChatMessage {
  id        String   @id @default(uuid())
  roomType  String   // TABLE, MARKET
  roomId    String
  userId    String
  user      User     @relation(fields: [userId], references: [id])
  body      String
  createdAt DateTime @default(now())
  editedAt  DateTime?
  deletedAt DateTime?

  @@index([roomType, roomId, createdAt])
}

model PushToken {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  token     String   @unique
  createdAt DateTime @default(now())
}
```

## 10. Testing, CI, operations

### 10.1 Tests

RNG (seeded, commit/reveal, no modulo bias); casino maths (RTP per game, BJ sim,
poker evaluator + side pots, Crazy enumeration, slot calibration); ledger (double
claim/spend, concurrency, retries, refunds, rebuild, caps); LMSR invariants;
state machines (timeouts, disconnects, restarts); realtime (identical result on
two clients, late join, stale intents); auth; frontend (stores, axe, reduced
motion); scenes (landing for every segment/outcome, director seek/abort,
screenshots, budgets, leaks, real devices).

### 10.2 CI/CD

PR: `npm ci` → Prisma generate → build/typecheck → test → format check. Push to
`main`: same, then publish `ghcr:latest`. Node version pinned once.

### 10.3 Database and deploy

`legacy-casino-db` (`postgres:17-alpine`) in VPS `~/legacy` compose, volume
`legacy_casino_pgdata`, no published port, `casino-db:5432/legacy_casino`,
`DATABASE_URL` ends `?schema=public`. Secrets only on the VPS. Migrations only;
`pg_dump -Fc` before risky changes; never `docker compose down -v`. Local dev:
PGlite or throwaway container, no FCM credentials. Domain
`casino.legacy-group.tech`, HTTPS.

## 11. 3D scenes

### 11.1 Art direction and limits

One venue, retrowave. Station colours: slots magenta, blackjack cyan, wheel
amber, poker violet. No 3D humans/dealer: cards leave the shoe, players are DOM
nameplates. One bright focal point per shot; only emissives bloom.

### 11.2 Architecture contract

`Pinia store (truth) → director/stage channel → GameScene (pictures)`, DOM HUD
beside it. Interface and rules: `src/client/src/three/core/types.ts`, `src/client/src/three/README.md`.

1. Scenes never decide outcomes; cosmetic randomness seeded from round id.
2. Outcome first: ledger moves at once, only the visible balance waits (`defer` / `revealPending`).
3. Every state reachable by `sync()`; `play()` ends equal to `sync()`.
4. Late join seeks with `startOffsetMs = serverNow − startedAt`.
5. One renderer for the app; scenes are lazy chunks and dispose everything.
6. Controls and text in the DOM; canvas `aria-hidden`; clickable meshes have a DOM equivalent.

Targets (measure; not all verified):

| | High | Medium | Low |
| :--- | :--- | :--- | :--- |
| fps | 60 | 45–60 | 30 |
| pixel ratio | 2 | 1.5 | 1.15 |
| triangles / draw calls | 800k / 200 | 450k / 150 | 250k / 100 |

Per-scene download ≤4 MB; idle 30 fps; stop when hidden; rebuild on context
loss; 2D fallback without WebGL2; record third-party assets in `ASSETS.md`
(CC0 textures only).

### 11.3 Lobby hall (built)

Landing page, `meta.stage`. 26 m LED wall (sun, mountains, grid), neon columns,
mirror floor; stations: Explosivo cabinet, blackjack table, money wheel,
roulette, poker table. Two hanging monitors (two busiest markets; top 3 + your
rank) painted by `monitorScreen.ts` with DOM links (`LobbyMonitors.vue`,
`lib/quad.ts`). Profile pictures are DOM images laid over the leaderboard screen
(`BOARD` in `monitorIds.ts`), so animated ones play; painted initials sit under
them. Nothing in the hall occludes them: recheck if a station or camera view moves. Name plates are DOM links; click flies in then routes; drag or
arrows walk stations, Enter opens, Escape returns; narrow screens show one
station with a swipe card; 2D lobby without WebGL2. Code:
`src/client/src/three/games/lobby/`, `LobbyView.vue`, `components/lobby/`. Measured 2026-12-04
(`npm run validate`): high 197 calls / 497k tris, medium 136 / 336k, low
88 / 214k. High has little headroom: surfaces facing up and flat dark panels are
kept out of the floor mirror.

### 11.4 Explosivo scene (built)

`ExplosivoScene.ts` + `cabinet.ts`, `band.ts`, `backdrop.ts`, `tileGrid.ts`.
Owns reduced motion (still pictures, no travel). Timelines: drop, cluster burst,
3×3 blast, wild creation, meter upgrade, free-spin takeover, result roll-up.
Self-lit symbols stay below bloom threshold. 2D fallback `Explosivo2D.vue`
consumes the same outcome.

### 11.5 Blackjack scene (built)

Presenter model: rest state `layout(snapshot)`, `play` animates toward it.
Hidden card is `{ id, hidden }` with blank face. Reusable cards
`kit/heroCards.ts`. Budgets measured: high 116 calls / 145k, medium 106 / 157k,
low 46 / 67k. Open polish: typographic courts, stacks move as one, felt print is
one bitmap.

### 11.6 Crazy Time scene

Built: 54-segment wheel, sprung flapper with ticks, top slot, hall. Landing:
`θ ≡ −(k + 0.5 + j)·s (mod 360)`, `s = 360/54`, seeded `j ∈ [−0.35, 0.35]`,
time-based easing so any client seeks.

Bonus rooms live in `three/games/crazytime/rooms/` (`BonusRoom` in `types.ts`):
the wheel set is hidden and the camera frames the room behind an exposure "door".
Built: Coin Flip (heavy coin on a cradle, two value plaques), Cash Hunt (108
instanced tiles, deal, shuffle, column flip; DOM picker `CashHuntPicker.vue` laid
over a level camera), Pachinko (peg wall; path computed back from the bucket,
DOUBLE repaints the buckets) and Crazy Time (doors part on a second wheel with
three flappers; picks and readings are the DOM bar). A room is registered in the
scene's `rooms` map, `STAGED_ROOMS` in `CrazyTimeView.vue` (its DOM board becomes
screen-reader text) and `BONUS_ROOMS` in `src/client/scripts/validate.mjs`.

### 11.7 Poker scene (built)

Ten-seat oval, your seat always bottom, phone turns the table, owns reduced
motion. Hidden cards carry no rank/suit in scene data. Budgets measured: high
95–102 calls / 317–346k, medium 94 / 317k, low 40 / 131k.

## 12. Decisions

Decided: Hono + Socket.IO; one server process in v1; Prisma; OIDC + socket
tickets; PWA; no API tokens; no rake; LMSR subsidy; Hold'em 10-max with unlimited
tables; 1,000 chips/day and `b = 700`, tune only after two weeks of data; two push
events; big wins ≤1 activity event per user per 10 min above 100×.

Open: poker ante (Phase 5);
chat-tag/big-win pushes (after v1); sit-and-go (after cash game settles); slots
route alias.

## 13. Risks

| Risk | Mitigation |
| :--- | :--- |
| LMSR rounding arbitrage / subsidy farming | round against trader, min trade, quorum, limits, 2 markets per creator, exclusions, admin void |
| Double settlement | idempotency keys, unique constraints, lock order |
| Payout exceeds supply | ledger caps, void |
| Maths drifts from docs | config is truth, tests pin it |
| Phones overheat | quality tiers, real-device pass (T-32) |
| IP | own art/sound/code, `ASSETS.md`, rename slot before any wider release |
| Auth change breaks sibling apps | additive only, enable client with release |
