import { describe, expect, it } from 'vitest'
import { cascadeRate } from './cascade'
import { FIESTA_BARS, FIESTA_SECONDS, melodyNotes, midiOf, renderFiesta, thirdBelow } from './fiesta'

const RATE = 8000

describe('fiesta loop', () => {
  const audio = renderFiesta(RATE)

  it('is exactly sixteen bars long and never clips', () => {
    expect(audio.length).toBe(Math.round(FIESTA_SECONDS * RATE))
    let peak = 0
    for (const value of audio) {
      expect(Number.isFinite(value)).toBe(true)
      peak = Math.max(peak, Math.abs(value))
    }
    expect(peak).toBeCloseTo(0.85, 2)
  })

  it('plays in every bar', () => {
    const bar = audio.length / FIESTA_BARS
    for (let b = 0; b < FIESTA_BARS; b += 1) {
      const slice = audio.subarray(Math.floor(b * bar), Math.floor((b + 1) * bar))
      const rms = Math.sqrt(slice.reduce((sum, v) => sum + v * v, 0) / slice.length)
      expect(rms).toBeGreaterThan(0.03)
    }
  })

  it('renders the same samples every time', () => {
    expect(renderFiesta(RATE)).toEqual(audio)
  })

  it('keeps the melody inside its bars, in order', () => {
    const notes = melodyNotes()
    notes.forEach((note, i) => {
      expect(note.at + note.length).toBeLessThanOrEqual(notes[i + 1]?.at ?? FIESTA_BARS * 4)
    })
  })

  it('harmonises a third below inside G major', () => {
    expect(thirdBelow(midiOf('D5'))).toBe(midiOf('B4'))
    expect(thirdBelow(midiOf('G5'))).toBe(midiOf('E5'))
    expect(thirdBelow(midiOf('A5'))).toBe(midiOf('F#5'))
  })
})

describe('cascade pitch', () => {
  it('climbs with each step and tops out at the octave', () => {
    const rates = Array.from({ length: 8 }, (_, step) => cascadeRate(step))
    for (let i = 1; i < rates.length; i += 1) expect(rates[i]).toBeGreaterThan(rates[i - 1]!)
    expect(rates[0]).toBe(1)
    expect(cascadeRate(40)).toBeCloseTo(2)
  })
})
