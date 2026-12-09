/**
 * Server randomness and commit–reveal (PLAN.md §6).
 *
 * Every round gets its own 256-bit seed from `randomBytes`. Its outcome is decided
 * by the stream below, so anyone holding the revealed seed can replay the round:
 *
 *   commitment = SHA-256(seed + roundId), hex
 *   block n    = HMAC-SHA-256(key = seed, message = roundId + ":" + n), n = 0, 1, …
 *   stream     = each block read as eight big-endian 32-bit integers
 *
 * `seed` is its 64-character hex text, used as it stands.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createRngFromUint32, type Rng } from './shared.ts'

export const newSeed = () => randomBytes(32).toString('hex')

export const commitment = (seed: string, roundId: string) =>
  createHash('sha256')
    .update(seed + roundId)
    .digest('hex')

export function roundRng(seed: string, roundId: string): Rng {
  let block = Buffer.alloc(0)
  let counter = 0
  let offset = 0
  return createRngFromUint32(() => {
    if (offset === block.length) {
      block = createHmac('sha256', seed).update(`${roundId}:${counter++}`).digest()
      offset = 0
    }
    const value = block.readUInt32BE(offset)
    offset += 4
    return value
  })
}
