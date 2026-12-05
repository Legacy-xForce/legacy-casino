/** What the casino server sends (`server/README.md`). Both sides are typed against this. */

export interface ApiMember {
  /** The Legacy account id (`sub`). */
  id: string
  username: string
  displayName: string
  avatarUrl: string | null
}

export interface ApiMe extends ApiMember {
  isAdmin: boolean
  balance: number
  netWorth: number
  streak: number
  /** What today's drop pays, or null once collected. */
  dailyAvailable: number | null
  bailoutAvailable: boolean
}

export interface ApiClaim {
  /** False when there was nothing to collect. */
  claimed: boolean
  amount: number
  balance: number
  streak: number
}

export interface ApiLedgerEntry {
  id: string
  type: string
  amount: number
  balanceAfter: number
  referenceType: string | null
  referenceId: string | null
  createdAt: string
}

export interface ApiLedgerPage {
  entries: ApiLedgerEntry[]
  /** Pass as `before` for older entries. */
  next: string | null
}

export interface ApiStanding extends ApiMember {
  rank: number
  netWorth: number
}

export interface ApiLeaderboard {
  standings: ApiStanding[]
}

/** Opens one live connection, once, within `expiresIn` seconds. */
export interface ApiStreamTicket {
  ticket: string
  expiresIn: number
}

export interface ApiRoundBet {
  betKey: string
  amount: number
}

/** A round still open. Its outcome is not here: nothing is revealed before it ends. */
export interface ApiRound {
  id: string
  game: string
  seedHash: string
  startedAt: string
  /** The member's own stakes in it. */
  bets: ApiRoundBet[]
}

/** Replaces what a client holds, on connecting and after any doubt. */
export interface ApiSnapshot {
  serverNow: number
  epoch: string
  /** The last `seq` accepted from the client asking. */
  seq: number
  me: ApiMe
  rounds: ApiRound[]
}
