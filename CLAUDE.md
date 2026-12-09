# Legacy Casino — working notes

Vue 3 + TypeScript + Vite + Pinia + Tailwind 4 + three.js 0.187. The web app needs
`VITE_API_URL` to reach `src/server/` (chips, claims, standings, every game, markets,
chat, activity and presence). Only `VITE_AUTH_DISABLED=true` runs it on local mock data. Plan: `PLAN.md` is the single plan
(status, ordered roadmap, spec). Read its §0 first; keep §S and §R current.

## Commands
- Web app (run in `src/client/`): `npm run format:check` (fix with `npm run format`), `npm run typecheck`, `npm run test`, `npm run build`, `npm run budget`: all run in CI, plus `npm run validate` (3D budgets, console errors and a route-switch leak test in a real browser; run it after scene changes)
- Screenshots: `node src/client/scripts/shot.mjs --url http://localhost:5173/<route> --out <file.png>` (`--mobile`, `--click`, `--eval`, `--frames`)

- Server (run in `src/server/`, own `package.json`; see `src/server/README.md`): `docker compose up -d --wait`, `npm run prisma:generate`, `npm run typecheck`, `npm test`, `npm run build`, `sh scripts/smoke.sh`

## Layout
- `src/server/` — Hono API, Prisma, ledger. Imports the rules from `src/client/src/shared/` through `src/server/src/shared.ts`; those files must stay free of browser APIs.
- `src/client/src/shared/` — pure game rules and config. No Vue, no three.
- `src/client/src/shared/stage.ts` — store → presenter channel. Outcome first, then animation.
- `src/client/src/shared/explosivo/` — Esqueleto Explosivo rules, config, calibration (the slot game; `PLAN.md` §7.3). Scene: `src/client/src/three/games/explosivo/`, grid kit `src/client/src/three/kit/tileGrid.ts`. Store `src/client/src/stores/explosivo.ts` (id `slots`).
- `src/client/src/shared/roulette/` — American roulette pockets, felt, resolver and exact RTP (`PLAN.md` §7.6). Scene `src/client/src/three/games/roulette/`, 2D wheel `src/client/src/components/fallback/Roulette2D.vue`, store `src/client/src/stores/roulette.ts`. The felt lives in the DOM; the scene frames itself between the HUD insets.
- Poker: rules `src/client/src/shared/poker/`, store `src/client/src/stores/poker.ts`, scene `src/client/src/three/games/poker/` (`layout.ts` is pure maths, seats rotate so yours is bottom; a phone turns the table), view `src/client/src/views/PokerView.vue`, 2D fallback `Poker2D.vue`. With a server, `src/client/src/stores/pokerServer.ts` stands in for the mock store.
- A game the server runs is not decided in the browser: the store sends an intent (`account.intent`, `src/client/src/lib/live/`), holds the win with `session.holdWin`, and bets `session.spendable`. Slots is the pattern; a wheel everyone shares goes through `src/client/src/stores/wheelLink.ts`; blackjack's store feeds the server's updates into its own event queue.
- Session: `balance` is truth; HUD shows `visibleBalance`. `applyDelta(x, label, { defer: key })` + `revealPending(key)` hold a win until its presentation ends.
- `src/client/src/stores/` — truth. With a server, `account.ts` holds its answers and `session.ts` derives from them; wire types in `src/client/src/shared/api.ts`.
- Sign-in: `src/client/src/lib/auth/` (OIDC against Legacy Auth), `src/client/src/stores/auth.ts`, guard in `src/client/src/router/index.ts`. `VITE_AUTH_DISABLED=true` skips it (`a11y` and `validate` set it; set it for `shot.mjs`).
- `src/client/src/three/core|look|fx` — engine. `src/client/src/three/kit` — cards, chips, felt. `src/client/src/three/games/*` — scenes. Contract: `src/client/src/three/core/types.ts`.
- `src/client/src/components/stage/` — canvas host and HUD over it. `src/client/src/audio/` — sound.

## Rules
- Chips move only through `src/server/src/ledger/`. Never run the server or its tests against the production database.
- Scenes never decide outcomes. Cosmetic randomness is seeded from the round id.
- Controls and result text stay in the DOM (keyboard + aria-live); canvas is aria-hidden.
- UI colours come from tokens in `src/client/src/style.css`; scene colours from `src/client/src/three/look/palette.ts`.
- Dispose every geometry, material and texture a scene creates.
- Honour `prefers-reduced-motion`.
- No emoji as game art. No third-party brand artwork.
