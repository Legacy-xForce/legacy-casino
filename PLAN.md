# Legacy Casino — Project Implementation Plan

## 1. Overview & Vision

**Legacy Casino** is a real-time, mobile-first social casino and prediction-market platform built exclusively for the Legacy friend group (~20 members). It integrates into the existing Legacy ecosystem alongside **Legacy Calendar** and **Legacy Tracker**, sharing identity via **Legacy Auth (OIDC)**.

Everything is play money: no deposits, no purchases, no cash-out, no real-money value. Chips are granted daily and can only be won, lost, or traded inside the group.

### Core pillars

- **Daily free-to-play economy:** a daily chip stipend on login plus a zero-balance bailout, wagerable across games and markets.
- **Exact casino mathematics:** authentic house edges, payout tables, shoe penetration and RNG distributions, all generated server-side with Node's `crypto.randomInt()` / `crypto.randomBytes()` and verified by simulation tests — not by inspection.
- **Real-time multiplayer & live presence:** friends share blackjack tables and 10-handed poker hands (with unlimited concurrent tables), watch the same Crazy Time wheel spin, see bets land live, and follow a group activity feed.
- **Friend-group prediction markets:** an LMSR-backed binary/multi-choice exchange for group events, inside jokes and real-world matches.
- **Zero-knowledge clients:** the client renders intent and animation; every outcome, balance change and settlement is decided and persisted by the server.

### Non-goals (v1)

Real money, payment providers, cash-out, public sign-up, native mobile apps (the web app is a PWA), personal API tokens, and multi-server horizontal scaling (see §8 for the upgrade path).

---

## 2. Ecosystem integration & prerequisites

This is a new app in an existing ecosystem; several things must land in other repositories **before** the casino can ship. They are hard dependencies, not configuration footnotes.

### 2.1 Legacy Auth changes (cross-repo, required)

`legacy-auth` currently models only `calendar` and `tracker`. The following must be added there:

- A boolean `scopes.casino` on `User`, exposed through the Admin API `PATCH /admin/users/:id` and embedded in access tokens (the legacy `{ calendar, tracker }` claim object is still what downstream apps read).
- New OIDC scopes `casino.read` and `casino.write` in the single `entitledResourceScopes` map; the boolean app scope grants both today, as it does for the other apps.
- A resource indicator `urn:legacy:casino` (RFC 8707); the access token's `aud` stays the plain app name `casino`.
- A registered public client `casino-spa` (Authorization Code + PKCE, S256 only) with exact redirect URIs including Cloudflare Pages preview subdomains, a post-logout URI, `backchannel_logout_uri`, `primary_resource: urn:legacy:casino`, and `allowed_scopes` including `openid profile offline_access casino.read casino.write`. Seed it disabled, rotate the secret if needed, enable it in the same release as the app. Add `casino-mobile` only if a native client is ever built.
- Back-channel logout delivery to `https://casino.legacy-group.tech/auth/backchannel-logout`.

### 2.2 What the casino backend must enforce

- Verify ES256 access tokens against the JWKS: `iss`, signature, `aud ∋ casino`, and `scope` containing `casino.read` for reads / `casino.write` for mutations (including the daily claim and every bet). No legacy ROPC tokens — this app has no pre-OIDC users.
- Verify back-channel logout tokens (`typ: logout+jwt`, `iss`, `aud` = `casino-spa`, `events` back-channel-logout claim, no `nonce`) and delete the session whose `sid` matches.
- Store refresh tokens server-side in `UserSession`; serialize all refreshes through one queue (same rule as tracker's web/app clients).
- WebSocket authentication uses **single-use tickets** from `POST /api/v1/streams/ticket` (requires `casino.read`), matching tracker's proven pattern — never a raw JWT in the socket handshake.

### 2.3 Conventions inherited from sibling projects

| Convention | Source | Applied here |
| :--- | :--- | :--- |
| Prisma migrations, never hand-edit prod tables | calendar | §10.3 |
| `/health` as container healthcheck | both | §8.3 |
| Scalar/OpenAPI generated from routes | both | §8.3 |
| Single shared token source, no hard-coded colours | tracker audit A-8 / F-1 | §3 |
| CI builds, type-checks and tests on every PR | tracker audit A-1 | §10.2 |
| Personal API tokens with `X-API-Token` | both | explicitly out of scope (§1) |
| FCM push for user-relevant events | both | §8.4 |
| Local dev must not use the production DB | both | §10.3 |

---

## 3. Tech stack & architecture

Decisions are made here, not deferred to implementation time.

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| HTTP API | Node.js 22 + TypeScript + **Hono** | Lightweight REST, OIDC callback/back-channel handling, one middleware pipeline. |
| Realtime | **Socket.IO** | Matches calendar's client/server stack; rooms, reconnects and acknowledgements beat raw `ws` for table play. Auth via single-use tickets (§2.2). |
| Database | PostgreSQL 17 + Prisma | ACID transactions, `SELECT … FOR UPDATE` on user rows, append-only ledger, generated migrations. |
| Cache / fan-out | Redis | **Required for multi-instance** (Socket.IO adapter + pub/sub). v1 runs a single server process and uses in-memory state for transient timers; the Redis adapter is the documented scale-out path (§8.2). |
| Frontend | Vue 3 (Composition API) + Vite + Pinia + Tailwind CSS 4 | Same as both sibling web apps; reactive stores fed by socket events. |
| Animation & audio | GSAP / Motion One + Canvas + Web Audio API | Wheel physics, card flips, reel stops, synthesized SFX. All animation is a *view* of server state. |
| PWA & push | Vite PWA plugin, Firebase Cloud Messaging | Installable, offline shell, push for claims/markets/wins. |
| Auth | Legacy Auth (OIDC, PKCE) | See §2. |

### Server authority rule

All randomness, game state, turn order, bet acceptance, timers, hand evaluation and settlement are server-side. The client sends intents (`BET`, `HIT`, `FOLD`, `PICK_TILE`, `TRADE`) tagged with `roundId` and a monotonic `seq`; the server rejects stale, duplicate, out-of-turn and post-deadline intents. Broadcast state is the only source of truth; a reconnecting client fetches a snapshot instead of guessing.

---

## 4. UI & design system

### 4.1 Theme tokens (single source)

Keep a checked-in token source (`src/shared/tokens.json`) that generates the CSS custom properties, the Tailwind theme and any JS constants. **Do not hard-code hex values in components** — the sibling audit showed hard-coded colours break alternate themes. Ship the retrowave default (Synthwave) plus a true-black (Midnight) and a pastel (Vaporwave) variant, selectable by `data-theme`, and make every surface use tokens (`bg-surface`, `border-outline`, `text-on-surface`).

- Background `#0B0E14` (Obsidian), elevated surfaces `#131822`, borders `rgba(255,255,255,0.08)`.
- Primary accent `#10B981` (wins / CTAs), secondary `#F59E0B` (VIP / leaderboard / daily bonus), danger `#EF4444`.
- Typography `Inter` / `Plus Jakarta Sans`; `font-variant-numeric: tabular-nums` enforced on all balances, odds, timers and multipliers.
- A contrast test parses the generated CSS and asserts WCAG AA on token pairs.

### 4.2 Navigation shell

- **Mobile (`<768px`):** sticky 56px top bar (logo, wallet pill with balance + daily-claim badge, avatar); fixed 64px bottom nav: `Lobby`, `Markets`, `Leaderboard`, `Activity`.
- **Desktop (`≥1024px`):** left nav rail, centred game stage, collapsible right sidebar with the live group win feed and table chat.
- **Shared HUD:** bottom-anchored chip tray (`10`, `50`, `100`, `500`, `MAX`, `UNDO`, `REBET`) with scale micro-animations; `navigator.vibrate()` haptics on supported devices only (iOS Safari has no support — degrade silently). Live presence avatars on lobby cards and betting tiles.

### 4.3 Accessibility (required, not polish)

- Chip tray and all game actions are keyboard operable with visible focus rings and documented shortcuts.
- Balances, odds and round results use `aria-live="polite"`; timers use text, not colour alone.
- `prefers-reduced-motion` disables wheel spin-up, reel blur and card-flip motion while keeping the same outcomes and result announce.
- Touch targets ≥44px; tabular numerals; never convey a bet spot by colour alone.

---

## 5. Economy & double-entry ledger

### 5.1 Ledger rules

- No balance mutation without an immutable ledger row. Insert `LedgerTransaction` and update `User.balance` in the **same** DB transaction, storing `balanceAfter` on the row.
- Every mutating request carries an idempotency key (`roundId + userId + action`, or `claimDate + type` for faucets); `LedgerTransaction.idempotencyKey` is unique, so retries are no-ops.
- Lock user rows in **sorted id order** with `SELECT … FOR UPDATE` before any multi-user settlement (marker payouts, market settlement) to avoid deadlocks.
- `User.balance` has `CHECK (balance >= 0)` in a migration. A reconciliation job can rebuild balances from the ledger and assert equality.
- `LedgerType`: `DAILY_CLAIM`, `BAILOUT_CLAIM`, `BET_PLACED`, `GAME_PAYOUT`, `BET_REFUND`, `MARKET_BUY`, `MARKET_SELL`, `MARKET_SETTLEMENT`, `MARKET_CANCEL_REFUND` (signed: a refund, or a clawback of profit when negative), `MARKET_FEE` (unused in v1), `HOUSE_SUBSIDY`. `referenceType` + `referenceId` identify the source and are indexed.

### 5.2 Faucet & ranking

- **Daily claim:** 1,000 chips once per *Europe/Rome* calendar day. Uniqueness is enforced by `DailyClaim(userId, claimDate, type)` — never by a mutable timestamp check alone.
- **Consecutive-day streak:** +100 per day up to +500, stored as `User.loginStreak`; a missed Rome day resets it.
- **Bailout:** 100 chips once per Rome day when liquid balance is exactly 0, with its own `DailyClaim` row.
- **Leaderboard:** ranked by **Total Net Worth** = `liquid_balance + Σ per market(chips received by selling every share held now)` (§7.5). Never mark shares at the latest price: a user's own purchase would raise their net worth. Also show biggest single multiplier hit and win rate. Define this formula once in `lib/net-worth.ts` and use it for bailout checks too.
- **Chip supply policy:** new chips come from the stipend and from the market maker's subsidy (bounded by `b·ln n` per market, §7.5); the house edge of the casino games is the sink. A dashboard metric tracks daily chips in vs. out, with the market subsidy shown separately, so the group economy can be rebalanced deliberately.

---

## 6. Security & randomness contract

- All outcomes use a single server-side `Rng` abstraction backed by `crypto.randomInt()` / `crypto.randomBytes()`; tests inject a seeded deterministic implementation.
- **Commit–reveal:** at round start persist `seedHash = sha256(seed + roundId)`; reveal `seed` at settlement. Clients can verify the outcome. `seed` is never sent before reveal.
- `crypto.randomInt` is unbiased, so no modulo reduction is used for wheel segments, cards, reels or bonus picks.
- Per-round payout ceilings are enforced in the ledger layer, not just in game code: no single settlement may exceed `MAX_PAYOUT` (default 2,000× stake, or 20,000× for Crazy Time bonuses). The LEDGER rejects anything above it and voids the round.
- Rate-limit intents per socket and per user; cap rapid market trades to prevent rounding-arbitrage probing.

---

## 7. Game specifications & casino math

### 7.1 Multiplayer Blackjack (5-seat tables)

- **Rules (~0.45–0.55% house edge, verified by simulation):** 6-deck shoe reshuffled at ~75% penetration; blackjack pays 3:2; dealer stands on all 17s (S17); double on any two cards, double-after-split allowed; split up to 4 hands total (three resplits), aces receive one card each and may be resplit once; a blackjack made after splitting pays 1:1; no surrender; dealer peeks for a natural after the initial deal; insurance pays 2:1 and even money is offered but never forced; dealer bust pushes nothing — remaining players win.
- **State machine:** `WAITING_FOR_BETS` (15s) → `DEALING` (two cards per active seat, dealer up-card + hole card) → `PLAYER_TURNS` (sequential 15s timer: `HIT`/`STAND`/`DOUBLE`/`SPLIT`) → `DEALER_TURN` (peek resolution, reveal, draw to 17) → `PAYOUT` (atomic ledger settlement, reset).
- **Timeouts & disconnects:** timeout auto-stands (never auto-hits). A disconnected seat is protected for the current hand, settled normally, then auto-sits-out after two missed hands; reconnect restores the seat from a snapshot.

### 7.2 Crazy Time (24/7 synchronized game show)

- **54-segment wheel (counts sum to 54):** 1 → 21, 2 → 13, 5 → 7, 10 → 4, Coin Flip → 4, Cash Hunt → 2, Pachinko → 2, Crazy Time → 1.
- **Payout notation:** multipliers are **total return on stake** — 1× (stake back), 2× (1:1 net), 5× (4:1 net), 10× (9:1 net). Never write them as net odds in code or UI.
- **Top slot:** a spot reel weighted by the wheel counts and a multiplier reel from `{2,3,4,5,7,10,15,20,25,50}`. It applies when the wheel result **matches the selected spot** — a server-side comparison, not client geometry (the old "aligned horizontally" wording was misleading). The multiplier applies to every backer of that spot, including bonus backers.
- **Betting window:** 15s before the wheel spins (research: ~15s).
- **Bonus rounds (all multiplier tables live in `src/shared/game-config.ts` and are asserted by the RTP test; these are the v1 calibration):**
  - **Coin Flip:** two sides each drawn from a weighted table `{2:10, 3:8, 4:6, 5:5, 7:4, 10:3, 15:2, 20:2, 25:1, 50:1}`; server executes a 50/50 flip.
  - **Cash Hunt:** 108 tiles `{1:20, 2:30, 5:20, 10:15, 25:10, 50:7, 100:4, 200:2}`. Each backer picks one tile within a 10s window; default pick is random server-side. Picks and reveal are broadcast together.
  - **Pachinko:** buckets `{1, 2, 5, 10, 25, 50, 100, DOUBLE, BONUS}`; `DOUBLE` doubles all bucket values and re-drops, `BONUS` re-drops. Hard cap: 10 re-drops and 20,000× final multiplier, then settle at the cap.
  - **Crazy Time:** 54-segment flapper wheel `{1:20, 2:13, 5:7, 10:4, 25:3, 50:2, 100:2, DOUBLE:2, TRIPLE:1}`; each backer picks one of Green/Blue/Yellow; `DOUBLE`/`TRIPLE` re-spin with the multiplier applied. Cap 20,000×.
- **RTP contract:** each bet spot targets 96–97% RTP including top-slot and bonus EV. A test exhaustively enumerates wheel × top-slot × bonus outcomes with exact weights and asserts the computed RTP is inside the band. Adjusting a multiplier table requires updating this test in the same PR.
- **Scheduling:** automated rounds every 2 minutes, 24/7, even with no players (no bets, no payouts). Round IDs are durable in `GameRound`; a restart resumes from the last settled round. Publish `{ roundId, seq, targetAngle, durationMs, revealAt, topSlot, serverNow }` so every client renders identical physics; clients correct for clock skew using `serverNow` and fetch a snapshot on late join.

### 7.3 Slots — Esqueleto Explosivo (5×5 cluster/avalanche)

Replaces the earlier 5×3 / 20-payline "Legacy Reels" spec. Full rules: [PLAN-EXPLOSIVO.md](PLAN-EXPLOSIVO.md) §2; code: `src/shared/explosivo/`.

- 5×5 grid, per-column weighted symbol tables, clusters of 5+ orthogonally connected identical symbols (wilds substitute), paytable by cluster size.
- Avalanche: winning tiles explode, survivors fall, new tiles drop; the multiplier doubles with each avalanche, `1,2,4,8,16,32`, and starts again at ×1 on every spin.
- Explosivo Wilds substitute, then explode, clearing a 3×3 square (top skulls and scatters survive); winning calavera clusters leave one behind. 3/4/5 scatters → 10/12/14 free spins, 2+ during them → +5, at most 50. In free spins every 3 exploded wilds double the ladder (up to ×1,024) and add a spin. Ante bet +25% for more scatters.
- 96.0–96.5% RTP for both stakes, `MAX_WIN = 2,000×` stake per round (paid spin plus its free spins). No exact enumeration is possible, so the band is set by a large stratified Monte Carlo calibration recorded in `src/shared/explosivo/calibration.ts` with its 95% interval; the committed test pins the config fingerprint and re-measures each component with a fixed seed.
- The frontend animation is cosmetic; the whole round is decided before anything moves.

### 7.4 No-Limit Texas Hold'em Poker

- **Format (v1):** **10-handed cash tables**, 5/10 blinds, default buy-in 1,000 chips (100 BB), min 40 BB / max 200 BB, **zero rake** — chips stay in the group, so poker is chip-conserving and the daily stipend is the only inflation source.
- **Unlimited players, 10 seats per hand:** a single hand is capped at 10 seats, but the platform has no player cap. The lobby lists open tables with free seats; joining auto-seats into the first available seat, and the server creates a new table when all existing tables are full. With ~20 members, everyone who shows up can play at once. More than 10 seats per hand is deliberately rejected: even at 10 seats a full hand takes minutes, and side-pot sets grow combinatorially. The group scales out through more tables, not bigger hands.
- **Hand flow:** dealer button and blinds rotate each hand (heads-up: button is SB and acts first preflop). Streets: preflop → flop → turn → river → showdown. Actions: `FOLD`, `CHECK`, `CALL`, `BET`, `RAISE` (min-raise = size of the last complete raise), `ALL_IN`; bet sizes come from the chip tray.
- **Timing:** 10s per action at 3+ players (15s heads-up) to keep 10-handed hands moving; timeout auto-checks when possible, otherwise auto-folds. Disconnected players keep their stack reserved and are auto-checked/folded for up to three hands, then sat out; reconnect restores the seat and any pending hole cards from a snapshot.
- **All-ins & side pots:** correct capping algorithm — main pot from the shortest all-in stack, successive side pots for deeper stacks, exact change returned, no rounding leakage, even with all 10 players all-in. Odd-chip splits go to the first player left of the button.
- **Showdown:** 7-card evaluator with full ranking and tie splitting; hole cards are hidden from spectators and table chat until showdown (anti-collusion), folded hands are mucked.
- **Verification:** exhaustive tests over all 5-card hands, known 7-card edge cases, all tie categories, and a side-pot matrix (2–10 players, multiple all-ins). The evaluator is a pure function in `src/shared/poker/`, used by both the server and the tests.
- **Later (post-v1):** sit-and-go tournaments, an ante experiment for 10-handed tables, and optional low-variance rake if the economy needs a stronger sink.

### 7.5 Friend-group prediction markets (LMSR)

Designed for **about 10 active traders**. With so few people there is rarely a counterparty, so an automated market maker always quotes a price. Pool (pari-mutuel) betting was rejected because the payout keeps moving after the bet and rewards waiting; an order book was rejected because it would sit empty. Shared code: `src/shared/markets/` (pure functions, used by the mockup today and the server later).

**Pricing**

- **AMM:** LMSR cost function $C(q) = b \cdot \ln\left(\sum_i e^{q_i / b}\right)$, where $q_i$ is outstanding shares of outcome $i$ and price $p_i = e^{q_i/b} / \sum_j e^{q_j/b}$. Buying $n$ shares of $i$ costs $C(q + n e_i) - C(q)$; selling refunds $C(q) - C(q - n e_i)$. A winning share pays **1 chip**.
- **Bet in chips:** spending $c$ chips on outcome $i$ buys $n = b \ln\frac{e^{c/b} - 1 + p_i}{p_i}$ shares. The UI shows chips, the payout if right and the price move, not abstract shares.
- **Liquidity `b = 700`**, the same for every market in v1. On a yes/no market from 50%, a 50-chip bet moves the price to 53%, 200 chips to 62% (paying 355), and 1,000 chips to 88% (paying 1,395). The earlier `b = 100` let a single 200-chip bet move it to 93%.
- **Precision contract:** compute cost deltas with a log-sum-exp helper (never a naive `ln(sum)` that overflows); store shares as `Decimal(14,6)`, prices as `Decimal(8,6)`. Trade in whole chips. **Round against the trader:** shares bought round down to 6 decimals, sale proceeds and settlement payouts round down to whole chips. (Half-up rounding would let many tiny trades extract chips.) The 1–99% bound is a **display clamp**; trading always uses full precision.
- **Funding:** the maker's worst-case loss per market is $b \ln n$: 485 chips for 2 outcomes, 769 for 3, 970 for 4, 1,254 for 6. It is covered by a `HOUSE_SUBSIDY` ledger entry from a system account. This **creates chips** and is the price of an always-available quote. At eight markets a week it is at most about 10,000 chips, against at least 70,000 from daily claims. No trading fees in v1.

**Core mechanics**

| Rule | Value |
| :--- | :--- |
| Outcomes | 2–6, mutually exclusive, exactly one winner; offer "Other" where needed. All start at equal prices. |
| Lock | Must be **before** the event starts. The resolver may close early. |
| Open markets per creator | 2 |
| Minimum trade | 10 chips |
| Position limit | At most **1,000 net chips** (bought minus sold) per user per market, and **250** during the first 12 hours, so seeing a market first does not capture the easy value. |
| Selling | Allowed until lock, at the maker's current price. |
| Quorum | Fewer than **3 distinct bettors** at resolution cancels the market (limits farming the subsidy with obvious questions). |
| Who may not trade | The resolver, and anyone the creator marks as able to control the outcome ("Will Marco be on time?" excludes Marco). An excluded person cannot be the resolver. |

**Resolution & disputes**

- After lock the resolver picks the winner and **must add a short note** (photo optional). This opens a **12-hour** `PENDING_SETTLEMENT` window, long enough for friends to see it.
- Two distinct bettors (anyone who has traded in the market) flagging a dispute move it to `DISPUTED`.
- **Jury:** members who never traded in the market, excluding the resolver. If fewer than 3 qualify, every member except the resolver. Voting lasts 24 hours or until every juror has voted. The outcome with most votes wins; a tie or fewer than 3 votes **cancels** the market.
- If the resolver has not acted 48 hours after lock, the creator (only if they never traded), otherwise an admin, may resolve.
- **Cancellation reverses cash flows, not cost basis:** each user is refunded their net spend. Someone who sold at a profit has it taken back, up to their current balance; the system absorbs any remainder. Refunding cost basis instead would let profits already taken stay while others are made whole, creating chips.

**UI:** price sparkline backed by persisted `MarketPricePoint` rows, a quote before every trade (payout if right, price before → after, remaining limit), "sell half / sell all" with the proceeds shown, live position value, and a persisted comment thread.

**Verification:** invariant tests for buy→sell round trips, price bounds and monotonicity, no profit from any trade sequence by a single trader, maker loss ≤ $b \ln n$ across random trade sequences, log-sum-exp stability at large $q$, cancellation sums and exact settlement sums.

**Review:** after two weeks of use, revisit `b`, the position limits and the subsidy against the chips-in/out metric.

### 7.6 American roulette (double zero)

38 pockets (1–36 plus green 0 and 00), standard wheel order and felt layout.
Payouts are total return on stake: straight 36×, split 18×, street 12×, corner
9×, six line 6×, dozen/column 3×, even money 2×, first five 7×. Exact RTP is
36/38 (5.26% edge) on every bet except the first five at 35/38 (7.89%). Full
rules, sources, config and tests: [PLAN-ROULETTE.md](PLAN-ROULETTE.md); code:
`src/shared/roulette/`.

---

## 8. API, realtime & observability

### 8.1 REST surface

Hono routes under `/api/v1`, typed request/response schemas, and an OpenAPI document generated from those schemas (Scalar at `/api`, mirrored in the SPA at `/docs`, as in the sibling apps). Every route carries its auth requirement and idempotency expectation. Mutating routes require `casino.write`.

### 8.2 Realtime rooms

Rooms: `lobby`, `market:<id>`, `table:<id>`, `round:<id>`. Socket handshake consumes a single-use ticket; the server subscribes the socket to rooms for seats/positions it actually owns. Actions are ack'd with `{ ok, seq }`; invalid actions return a code the client can show. Broadcasts are serialized once per distinct payload (the sibling audit's B-3 lesson) and include `roundId`/`seq` for ordering. On reconnect the client calls `GET /api/v1/state/snapshot` and replaces local state entirely. In-memory round state is mirrored into `GameRound.result` at each transition so a restart can finish or void in-flight rounds; moving to multiple instances adds the Redis Socket.IO adapter and pub/sub, with no application change.

### 8.3 Health & diagnostics

- `GET /health` checks the DB and returns `{ status, version, uptime, activeRounds }`; it is the container healthcheck and gates deployments.
- Structured JSON logs with `requestId`, `userId`, `roundId`; no balance or seed values in logs. A minimal metrics endpoint exposes active sockets, rounds, and ledger-write latency.
- Admin endpoints (guarded by `role: admin`): pause/resume market resolution, void and refund a round, inspect a user's ledger, and force a resolver fallback. Every admin action writes an audit row.

### 8.4 Push notifications

FCM in v1 with exactly two events enabled by default: **daily claim available** and **market resolved/disputed**. Chat tags and big wins are out of scope for v1 (big wins appear in the activity feed instead, rate-limited below). Users may disable either event locally per device; a missing `firebase.json` skips delivery gracefully (calendar pattern).

---

## 9. Database schema blueprint (Prisma)

`CHECK` constraints and partial/unique indexes that Prisma cannot express go into generated migrations. All money is `Decimal`, never floating point.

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

  sessions        UserSession[]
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

model UserSession {
  id              String    @id @default(uuid())
  userId          String
  user            User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  sid             String    @unique
  refreshTokenHash String
  createdAt       DateTime  @default(now())
  expiresAt       DateTime
  revokedAt       DateTime?

  @@index([userId])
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

  @@index([userId, createdAt])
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

---

## 10. Testing, CI & operations

### 10.1 Test strategy

| Layer | What is tested |
| :--- | :--- |
| RNG | Seeded deterministic RNG; commit/reveal hash verification; no modulo bias. |
| Casino math | Exhaustive/Monte Carlo RTP for every game and market bet; blackjack rule-edge simulation; poker evaluator + side-pot matrix; Crazy Time bonus and top-slot enumeration; slot paytable enumeration. |
| Ledger | Double claim, double spend, concurrent `FOR UPDATE` settlements, idempotent retries, refund paths, balance rebuild from ledger, payout caps. |
| LMSR | Buy/sell round trips, price bounds/monotonicity, log-sum-exp stability, no single-trader profit, maker loss ≤ b·ln n, position limits, quorum, jury and vote tallies, cancellation and settlement sums (`src/shared/markets/*.test.ts`). |
| State machines | Blackjack and poker turns, 15s timeouts, disconnects, reconnects, round restarts/voids. |
| Realtime | Two clients see identical round animation and result; late join gets a snapshot; stale/duplicate intents rejected. |
| Auth | `aud`/scope rejection, ticket single-use, back-channel logout deletes the right session. |
| Frontend | Vitest stores/components, axe accessibility checks, reduced-motion path, formatters against shared fixtures. |

CI runs all of these on every PR; RTP and evaluator suites are non-negotiable gates.

### 10.2 CI/CD

- On `pull_request`: `npm ci` → Prisma generate → `npm run build` (typecheck) → `npm test` → `npm run format:check` for both packages. Publish a single coverage artifact.
- On push to `main`: same checks, then build and publish the container image as `ghcr:latest` (a red PR can never reach production).
- Node version pinned in one place and consumed by CI, Docker and `README`/`CLAUDE.md` — the sibling audit's A-2/A-14 lesson.
- Add `CLAUDE.md` (architecture, commands, gotchas) and `README.md` (install, dev, docs links) to the repo from day one.

### 10.3 Database & local development

- Production: `legacy-casino-db` (`postgres:17-alpine`) in the VPS `~/legacy` compose project, volume `legacy_casino_pgdata`, reachable only inside the Docker network (`casino-db:5432`, database `legacy_casino`). **No published port.**
- Credentials live only on the VPS (`~/legacy/.env`, `~/legacy/casino/.env`), never in the repo. `DATABASE_URL` ends in `?schema=public`.
- Schema changes are Prisma migrations only; never hand-edit production tables. `pg_dump -Fc` backup before any risky change; never `docker compose down -v`.
- **Local development must not use the production DB.** Use PGlite or a throwaway local container via `DATABASE_URL`, and leave FCM credentials unset so pushes are skipped.
- Deploy domain `casino.legacy-group.tech` with HTTPS; OIDC redirect URIs registered exactly (plus preview subdomains).

---

## 11. Phased roadmap & definition of done

| Phase | Scope | Done when |
| :--- | :--- | :--- |
| **0 — Foundation** | Repo scaffold, CLAUDE.md/README, auth scope + client registration, `/health`, OpenAPI, CI, Prisma migrations, ledger + claims with idempotency, PWA shell, theme tokens | Two seeded users can sign in, claim twice (second is a no-op), and see the same balance in the API and ledger; CI green on a PR. |
| **1 — Slots** | Esqueleto Explosivo (PLAN-EXPLOSIVO.md): single-player rounds, RNG commit/reveal, calibration + RTP regression test, stake/ante controls, animation/reduction settings | Cluster, avalanche, wild, free-spin, ante and cap tests pass; the recorded calibration interval lies inside 96.0–96.5% for both stakes; a full round settles atomically and is verifiable from its seed. |
| **2 — Blackjack** | Tables, seats, 5-state machine, timers, disconnect handling, simulation test | Two clients play the same hand; timeout/disconnect settle correctly; simulated edge in 0.45–0.55%. |
| **3 — Markets** | Creation, LMSR trading, positions, disputes/votes, comments, price history, sparkline, settlement | Invariant tests pass; a disputed market resolves by vote; net worth matches the leaderboard; a two-week chips-in/out review is scheduled from launch. |
| **4 — Crazy Time** | 24/7 scheduler, wheel, top slot, all four bonuses, synchronized animation, caps | All clients render one identical spin; bonus EV and caps asserted; restart resumes safely. |
| **5 — Poker** | 10-handed NLHE, unlimited concurrent tables with auto-seating, side pots, evaluator, timers, anti-collusion, hand history | Evaluator and side-pot suites pass; a 10-player all-in hand splits exactly; no hole cards leak; a full lobby can open a second table without config changes. |
| **6 — Social & polish** | Activity feed with big-win rate limit, table chat, FCM (claim + market only), leaderboard stats, admin tools, a11y pass, contrast test | axe-clean, `prefers-reduced-motion` honoured, admin can void/refund, push works and can be disabled locally, big wins are capped at one event per user per 10 minutes. |

Phase 0 is a hard gate: no game code lands before the ledger, auth and CI are in place.

---

## 12. Decisions & open questions

**Decided:** Hono + Socket.IO; single server process for v1, Redis adopted when a **second server process** is introduced; Prisma migrations; OIDC access tokens with single-use socket tickets; PWA (no native app in v1); no API tokens; no rake; LMSR losses paid by a house subsidy; no real money.

**Decided from the design review:**

1. **Poker:** Texas Hold'em, 10 seats per hand, unlimited concurrent players via auto-seating and on-demand table creation. S&Gs / 9-max deferred.
2. **Economy:** ship 1,000 chips/day and `b = 700` with the limits in §7.5, then measure chips-in/out for two weeks and tune only from that data (scheduled after Phase 3).
3. **Push:** only daily-claim-available and market-resolved/disputed are on by default; chat tags and big wins are out of scope for v1.
4. **Redis:** add the Socket.IO adapter and pub/sub when running a second server process, not on a load guess.
5. **Big wins:** at most one activity event per user per 10 minutes (deduped by `roundId`), threshold >100× unchanged.

**Still open — resolve in the named phase:**

1. Whether 10-handed cash needs an ante to open action (start without one; review in Phase 5).
2. Whether chat-tag or big-win pushes are wanted after v1 (Phase 6+).
3. Whether sit-and-go tournaments are worth building after the cash game has settled in (Phase 5+).

---

## 13. Risks & mitigations

| Risk | Mitigation |
| :--- | :--- |
| Rounding arbitrage in LMSR drains the house subsidy | Round against the trader, minimum trade, invariant tests, rate limit. |
| Friends farm the market subsidy with obvious questions or inside knowledge | Three-bettor quorum, position and early limits, two open markets per creator, excluded participants, admin void. |
| Double settlement on retry/reconnect | Idempotency keys, unique constraints, transaction-order locks. |
| A multiplier hit exceeds the chip supply | Ledger-level payout caps and round voiding. |
| Math documentation drifts from code | Config lives in one file and is consumed by both the engine and the RTP test; changing it without the test fails CI. |
| Friends' real relationships strained by market disputes or poker losses | Play money only, transparent rules, dispute vote with admin fallback, opt-in chat. |
| 10-handed poker hands drag or stall the table | 10s action timer (15s heads-up), auto-check/fold on timeout, auto-sit-out after three missed hands, and more tables instead of more seats. |
| Big-win feed drowns out other activity | One event per user per 10 minutes, deduped by `roundId`. |
| Auth scope change breaks other apps | Additive scope/resource change in auth; keep existing clients untouched; enable `casino-spa` only with the app. |
