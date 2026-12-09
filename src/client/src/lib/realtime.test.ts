import { afterAll, expect, it, vi } from 'vitest'
import { isValidPayload, resolveRound, type CrazyRoundPayload } from '@/shared/crazytime/resolve'
import { segmentAtAngle } from '@/shared/crazytime/wheel'

vi.useFakeTimers()
vi.stubGlobal('window', globalThis)
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('the mock feed publishes rounds the store can settle, landing on the winner', async () => {
  const { createMockSocket } = await import('./realtime')
  const socket = createMockSocket()
  const rounds: CrazyRoundPayload[] = []
  socket.on('crazy:round:start', (payload: CrazyRoundPayload) => rounds.push(payload))
  vi.advanceTimersByTime(32_000 * 60)
  expect(rounds).toHaveLength(60)
  expect(new Set(rounds.map((round) => round.roundId)).size).toBe(60)
  for (const payload of rounds) {
    expect(isValidPayload(payload)).toBe(true)
    expect(segmentAtAngle(resolveRound(payload, 91).targetAngle)).toBe(payload.winningSegment)
  }
})
