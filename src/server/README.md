# Legacy Casino server

Hono on Node, PostgreSQL through Prisma. The rules it runs are the web app's
`../client/src/shared/`, re-exported by `src/shared.ts` and bundled into the build.

## Run

```bash
npm install
docker compose up -d --wait     # throwaway database on 127.0.0.1:5433
cp .env.example .env
npm run prisma:generate
set -a; . ./.env; set +a        # the Prisma CLI reads the environment
npm run migrate
npm run dev                     # http://localhost:3000, API reference at /api
```

Never point `.env` at the production database.

## With the web app

Start the server, then run the web app with `VITE_API_URL=http://localhost:3000`
(in `.env.local`). Sign-in must be on. Tokens come from `AUTH_ISSUER`, by default
production Legacy Auth, which the server only reads keys from; members and chips
live in your local database.

## Check

```bash
npm run typecheck
npm test                # needs the compose database; wipes `casino_test`
npm run build
sh scripts/smoke.sh     # builds the image and boots it against an empty database
```

## API

| Route | Scope | |
| :--- | :--- | :--- |
| `GET /health` | none | status, version, uptime, active rounds; 503 without the database |
| `GET /api`, `/api/openapi.json` | none | reference and OpenAPI document |
| `GET /api/v1/me` | `casino.read` | chips, net worth, streak, what can be claimed |
| `GET /api/v1/me/ledger` | `casino.read` | own entries, newest first |
| `GET /api/v1/leaderboard` | `casino.read` | members by net worth |
| `POST /api/v1/claims/daily` | `casino.write` | once per Europe/Rome day |
| `POST /api/v1/claims/bailout` | `casino.write` | once a day, only at zero chips |
| `POST /api/v1/streams/ticket` | `casino.read` | single-use ticket for a live connection, 30 s |
| `GET /api/v1/rounds/:id` | `casino.read` | a round; seed and outcome once it has ended |
| `GET /api/v1/games/crazy-time` | `casino.read` | the open round or the latest spin, and recent results |
| `GET /api/v1/games/roulette` | `casino.read` | the same for the roulette wheel |
| `GET /api/v1/games/blackjack` | `casino.read` | the table: seats, cards (hole card hidden), whose turn |
| `GET /api/v1/markets`, `GET /api/v1/markets/{id}` | `casino.read` | markets, with your own trades and vote only |
| `GET /api/v1/chat/{room}` | `casino.read` | the latest 50 messages of a room (`lobby` or a game's room) |
| `GET /api/v1/activity` | `casino.read` | recent group activity |
| `GET /api/v1/presence` | `casino.read` | members with a connection open, and where each says they are |
| `GET /api/v1/state/snapshot?client=` | `casino.read` | member, open rounds, own stakes, intent position |
| `POST /auth/backchannel-logout` | logout token | Legacy Auth ends a session |

Requests carry the Legacy Auth access token (`Authorization: Bearer`), verified
against the issuer's JWKS. Errors are `{ error, message }`.

The browser keeps the sign-in session. When it ends at Legacy Auth, the OP posts
a logout token and the server refuses that session's access tokens from then on.
For this, `casino-spa` needs `backchannel_logout_uri` set to this server's
`/auth/backchannel-logout`.

## Chips

`src/ledger/ledger.ts` is the only writer of balances. `npm run build && node
dist/reconcile.js` lists balances that disagree with the ledger; `--fix` rebuilds
them from it. The server also runs the check at start and every six hours.

## Rounds and fairness

A round opens with a secret seed and publishes `SHA-256(seed + roundId)`; the
seed is revealed when it ends. `src/rng.ts` documents the stream that decides the
outcome, so a revealed seed replays its round. `src/ledger/rounds.ts` ends each
round once: settled, or void with every stake returned. A payout winning more
than 2,000× its stake (20,000× on Crazy Time bonus spots) voids the round. Rounds
left open by a stopped server are voided at the next start.

Routes that change something allow a burst of 20 per member, then 5 a second.

## Live connection

Socket.IO on the same port, WebSocket only; the wire types are
`../client/src/shared/live.ts`. Connect with `auth: { ticket, clientId }`. Every
connection joins `lobby` and a private channel; `subscribe` adds `market:<id>`,
`table:<id>` or `round:<id>`. Changes are sent as `intent` with `epoch`, a rising
`seq` and, inside a round, `roundId`; repeats, overtaken ones, ones written for a
previous server process and ones for an ended round are refused. The server
closes a connection on logout, or when the token behind its ticket lapses unless
a fresh ticket arrives as `renew` first; a client closed that way reconnects by
hand, then loads a snapshot.

| Intent | Data | Result |
| :--- | :--- | :--- |
| `SPIN` | `{ bet, mode: base \| ante \| buy }` | a whole slot round, settled, with its revealed seed |
| `CRAZY_BET` (in a round) | `{ spot, amount }` | the chips left |
| `CRAZY_PICK` (in a round) | `{ pick }` | a Cash Hunt tile or Crazy Time flapper, until the window closes |
| `ROULETTE_BET` (in a round) | `{ key, amount }` | the chips left |
| `BJ_SIT`, `BJ_LEAVE` | `{ seat }`, `{}` | |
| `BJ_BET` | `{ amount }` | the chips left |
| `BJ_ACT`, `BJ_INSURE` (in a round) | `{ move }`, `{ take }` | the chips left |
| `MARKET_CREATE` | `{ question, options, lockDays, resolverId, excludedIds }` | `{ marketId }` |
| `CHAT_SEND` | `{ room, body }` (≤ 200 characters; 5 at once, then one every 2 s) | `{ id }`; everyone hears `chat:message` |
| `PRESENCE_SET` | `{ place }` | `{}`; everyone hears `presence:update` |
| `MARKET_BUY`, `MARKET_SELL` | `{ marketId, optionId, chips, minShares }`, `{ …, fraction, minChips }` | the chips left |
| `MARKET_LOCK`, `MARKET_FLAG`, `MARKET_DECLARE`, `MARKET_VOTE`, `MARKET_COMMENT` | `{ marketId }`, plus `optionId`, `note` or `body` | |

A slot round commits and reveals in the same transaction, so the revealed seed
shows that the round replays, not that the seed was fixed before the bet.

## Wheels

`src/games/wheel.ts` runs a wheel everyone shares: a round commits to a seed as
bets open, is decided from it when they close, and the next one follows. Messages
(`<game>:open`, `bets`, `spin`, `outcome`, `paid`, `void`) are in
`../client/src/shared/wheel.ts`; `paid` goes only to the winner. A round a restart
interrupts is voided.

| Wheel | Round every | Bets for | |
| :--- | :--- | :--- | :--- |
| Crazy Time (`crazy`) | `CRAZY_ROUND_SECONDS` (120) | 15 s | Cash Hunt and Crazy Time rounds that someone backs are settled when the pick window ends |
| Roulette (`roulette`) | `ROULETTE_ROUND_SECONDS` (45) | 20 s | settled as the wheel starts to turn; at most 5,000 on one bet |

## Blackjack

`src/games/blackjack.ts` holds one five-seat table. The first bet opens a hand and
a 15 s betting window, which closes early once everyone seated and connected has
bet. Decisions have 15 s plus the time it takes to watch the cards before them; a
timeout stands, or declines insurance. Updates (`blackjack:update`, each step with
the table as of that moment) and `blackjack:paid` are in
`../client/src/shared/blackjack/live.ts`. A seat is given up after two missed hands, or
after two minutes without a connection while it has nothing at stake. Each hand is
dealt from six decks shuffled from the round's seed, so the revealed seed and the
recorded moves replay it. Seats live in memory: a restart empties them and voids
the hand in play.

## Markets

`src/markets.ts` keeps the books; the maths and rules are `../client/src/shared/markets/`.
Every change locks the market's row, so each trade is priced after the one before,
and carries the least the member will accept (`minShares`, `minChips`). Trades, new
markets and comments are limited per member (`TRADE_LIMIT`). A timer closes
betting, pays undisputed results after 12 h and ends votes after 24 h.
`markets:changed` tells clients to read again; wire types are in
`../client/src/shared/markets/live.ts`. Photos on results are not stored.

`node dist/flows.js [days]` prints chips minted, kept by the games and paid by the
market maker on each settled market (default 14 days), for reviewing `b`, the
limits and the subsidy. Run it two weeks after members start trading.

## Poker

`src/games/poker.ts` runs the tables; wire types are in
`../client/src/shared/poker/live.ts`. Intents: `POKER_JOIN`, `POKER_LEAVE`, `POKER_BACK`,
`POKER_ACT` (in the hand's round). Routes: `GET /api/v1/games/poker` and
`/api/v1/games/poker/hands`. Buy-in and cash-out are ledger entries; stacks are
saved when a hand ends. Own hole cards are sent to their owner only, and a poker
round's seed is never published.

## Schema

Change `prisma/schema.prisma`, then `npx prisma migrate dev --name <what>` against
the local database. Constraints Prisma cannot express are written into the
migration by hand.

## Container

`docker build -f src/server/Dockerfile .` from the repository root. CI builds it on
pull requests that touch `src/server/` or `src/client/src/shared/`, and on `main` publishes
`ghcr.io/legacy-xforce/legacy-casino-server` (`latest`, `sha-<commit>`; amd64 and
arm64), then triggers Coolify when the repository has `COOLIFY_WEBHOOK` and
`COOLIFY_TOKEN` (`.github/workflows/server-image.yml`). It applies pending
migrations, then serves on `PORT` (3000). Needs `DATABASE_URL`; optional
`AUTH_ISSUER`, `OIDC_CLIENT_ID`, `CORS_ORIGINS`, `APP_VERSION`,
`CRAZY_ROUND_SECONDS` (at least 45), `ROULETTE_ROUND_SECONDS` (at least 35).
