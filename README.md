# Legacy Casino — frontend mockup

<p align="center">
  <img alt="Legacy Casino" src="docs/brand/legacy-casino.svg" width="96">
</p>

A Vite + Vue 3 + TypeScript build of the Legacy Casino UI. By default everything on
screen runs on local mock data; sign-in is real, through Legacy Auth. The backend is
being built in [`server/`](server/README.md): with `VITE_API_URL` set, chips, the
daily claim, the leaderboard, slots, Crazy Time, roulette and blackjack come from it,
and poker and the markets stay practice.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build
npm run typecheck
npm test
npm run format     # Prettier; CI runs format:check
```

## Sign-in

Every page needs a Legacy Auth session (OIDC, authorization code + PKCE, public
client `casino-spa`). An account gets in only with casino access turned on in the
Legacy Auth console, and the client must be enabled there
(`POST /admin/oidc/clients/casino-spa/enable`). Redirect URIs cover
`casino.legacy-group.tech`, `legacy-casino.pages.dev` (and previews) and
`localhost:5173`. For UI work without an account, put `VITE_AUTH_DISABLED=true`
in `.env.local`; `VITE_AUTH_URL` points at another OP.

## Screenshots

| Desktop lobby | Mobile lobby |
| :--- | :--- |
| ![Lobby desktop](mockups/lobby.png) | ![Lobby mobile](mockups/mobile.png) |

| Crazy Time | Roulette | Blackjack | Poker |
| :--- | :--- | :--- | :--- |
| ![Crazy Time](mockups/crazy.png) | ![Roulette](mockups/roulette.png) | ![Blackjack](mockups/blackjack.png) | ![Poker](mockups/poker.png) |

| Esqueleto Explosivo (2D board) |
| :--- |
| ![Esqueleto Explosivo](mockups/explosivo.png) |

## What is in the prototype

| Route | Screen |
| :--- | :--- |
| `/` | Lobby: wallet/streak hero, live-game strip, game cards, open positions |
| `/markets` | Market list, filters, search, and a create-market dialog |
| `/markets/:id` | Market detail: probability chart, outcomes, bet and sell with quotes, comments, dispute/vote, demo resolution |
| `/leaderboard` | Podium, net-worth ranking, stats |
| `/activity` | Filterable group activity feed + table chat |
| `/games/blackjack` | 5-seat table, dealer state machine, chip tray, hit/stand/double/split, hand journal |
| `/games/crazy-time` | 3D 54-segment wheel (SVG fallback), top slot, 8 bet spots with live presence, synchronized spin, four bonus rounds |
| `/games/roulette` | American 38-pocket wheel, full felt (straight, split, street, corner, six line, first five, dozens, columns, even money), live presence, exact 5.26%/7.89% edges ([PLAN.md](PLAN.md) §7.6) |
| `/games/slots` | Esqueleto Explosivo: 5×5 cluster pays, avalanches, multiplier ladder, Explosivo Wilds, a wild meter in free spins, ante bet and a 79.1× feature buy, in an original Día de Muertos skin ([PLAN.md](PLAN.md) §7.3) |
| `/games/poker` | 10-seat tables, auto-seating, unlimited new tables, board/dealer button, actions |

The shell has a sticky top bar with wallet pill, desktop left rail, desktop right
sidebar (activity + chat), and a fixed mobile bottom nav. The look is retrowave
(Jost, neon on indigo) with three themes, cycled by the palette button:
Synthwave (default), Midnight (true black) and Vaporwave (pastel). All colours
come from CSS token blocks in `src/style.css`; hex literals outside
artwork are still being removed (PLAN.md T-35).

## Mock data & state

- `src/mock/data.ts` — friends, activity, chat, tables, wheel spots; `src/mock/markets.ts` — markets, built by replaying bets.
- `src/shared/markets/` — LMSR market maker and market rules (`PLAN.md` §7.5).
- `src/shared/explosivo/` — Esqueleto Explosivo rules, config and calibration record (see `PLAN.md` §7.3).
- `src/stores/` — Pinia stores own the session/wallet, presence, chat, activity,
  markets, and each game. Actions already follow the plan's rules (idempotent
  claims, buy/sell at LMSR prices, buy-ins, bet accounting, payout caps) but
  settle locally instead of through a backend.
- `src/lib/cards.ts` — card drawing and blackjack hand totals.
- `src/shared/roulette/` — American roulette rules, wheel maths, resolver and exact RTP table (see `PLAN.md` §7.6). Scene: `src/three/games/roulette/`, 2D wheel `src/components/fallback/Roulette2D.vue`, store `src/stores/roulette.ts`.

## Realtime (Socket.IO ready)

`src/lib/realtime.ts` exports one socket-like interface with `on`, `off`, `emit`
and `connected`:

- With no `VITE_REALTIME_URL`, a `MockSocket` emits the same event names on
  timers: `presence:update`, `market:trade`, `crazy:round:start`,
  `roulette:round:start`, `activity:new`, and `chat:message`. This is what the
  screenshots use.
- Set `VITE_REALTIME_URL` in `.env` to use `socket.io-client` against a real
  backend instead. The stores subscribe in `registerRealtime()`
  (`src/stores/realtime.ts`), so no view needs to change.

Copy `.env.example` to `.env` to get started. Later the backend will also issue
single-use socket tickets (the mock feed authenticates nobody).

## Not implemented yet

Server-side token verification and back-channel logout, real ledger transactions, persisted data,
server-authoritative game logic and RNG commit/reveal verification.
Status, roadmap and backend spec live in [PLAN.md](PLAN.md).
