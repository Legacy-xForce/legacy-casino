/**
 * Recorded calibration of EXPLOSIVO_CONFIG (PLAN-EXPLOSIVO.md §2.6), 2026-11-29.
 *
 * Method: stratified Monte Carlo on 16 worker threads, xoshiro128** streams.
 * RTP = (E[paid spin] + P(trigger) · E[feature]) / cost. Each feature run starts
 * from a recorded triggering spin's win and free-spin award, so the 2000× round
 * cap is exact. Base: 4×10⁸ paid spins + 1.6×10⁷ features; ante: 3×10⁸ + 1.6×10⁷.
 * ci95 = rtp ± 1.96·se, se from Var(B + μF·T)/n + P(T)²·Var(F)/m.
 *
 * paidSpin is the mean paid-spin win in stakes (not divided by cost).
 * plainSdPerRound is the SD of one full round's return, in stakes; it shows why
 * a plain test cannot verify the band (200k rounds give ±5 points).
 *
 * Any config change alters the fingerprint, and the test fails until this is rerun.
 * A change to the rules in evaluate.ts or spin.ts needs a rerun too.
 */
export const CALIBRATION = {
  fingerprint: '8195c041',
  date: '2026-11-29',
  /** Free-spin round after a natural base-stake trigger. */
  featureMean: 78.18,
  featureSd: 147.2,
  featureCappedRate: 0.00085,
  /**
   * Feature buy: mean win of a whole bought round (trigger spin and free spins),
   * in stakes. 2×10⁷ rounds, se 0.032.
   */
  buyValue: 76.22,
  buySd: 144.1,
  base: {
    rtp: 0.9627,
    se: 0.000352,
    ci95: [0.96201, 0.96339],
    paidSpin: 0.5636,
    triggerOneIn: 195.9,
    hitRate: 0.296,
    plainSdPerRound: 12.08,
  },
  ante: {
    rtp: 0.9633,
    se: 0.000421,
    ci95: [0.96244, 0.96409],
    paidSpin: 0.5535,
    triggerOneIn: 121.1,
    hitRate: 0.2934,
    plainSdPerRound: 15.34,
  },
} as const
