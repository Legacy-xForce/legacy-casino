/**
 * The plan's `rng.ts` slot: the project already has one injectable RNG for every
 * game (`src/shared/rng.ts`, mulberry32 for tests, Web Crypto for outcomes), so
 * Esqueleto Explosivo re-exports it instead of keeping a second implementation.
 */
export { createCryptoRng, createSeededRng, hashSeed, type Rng } from '../rng'
