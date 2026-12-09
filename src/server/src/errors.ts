export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'insufficient_funds'
  | 'idempotency_conflict'
  | 'round_closed'
  | 'round_voided'
  | 'duplicate_intent'
  | 'stale_intent'
  | 'unknown_intent'
  | 'rate_limited'
  | 'not_found'
  | 'auth_unavailable'
  | 'bad_request'
  | 'internal'

const STATUS = {
  unauthorized: 401,
  forbidden: 403,
  insufficient_funds: 409,
  idempotency_conflict: 409,
  round_closed: 409,
  round_voided: 500,
  duplicate_intent: 409,
  stale_intent: 409,
  unknown_intent: 400,
  rate_limited: 429,
  not_found: 404,
  auth_unavailable: 503,
  bad_request: 400,
  internal: 500,
} as const satisfies Record<ErrorCode, number>

/** A refusal the client is told about, as `{ error: code, message }`. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
  }

  get status() {
    return STATUS[this.code]
  }
}
