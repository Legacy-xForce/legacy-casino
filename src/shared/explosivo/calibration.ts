/**
 * Recorded calibration of EXPLOSIVO_CONFIG (PLAN-EXPLOSIVO.md §2.6), 2026-11-28.
 *
 * Method: stratified Monte Carlo on 8 worker threads, xoshiro128** streams.
 * RTP = (E[paid spin] + P(trigger) · E[feature]) / cost. Each feature run starts
 * from a recorded triggering spin's win, so the 2000× round cap is exact.
 * Base: 4×10⁸ paid spins + 1.6×10⁷ features; ante: 3×10⁸ + 1.6×10⁷.
 * ci95 = rtp ± 1.96·se, se from Var(B + μF·T)/n + P(T)²·Var(F)/m.
 *
 * paidSpin is the mean paid-spin win in stakes (not divided by cost).
 * plainSdPerRound is the SD of one full round's return, in stakes; it shows why
 * a plain test cannot verify the band (200k rounds give ±7.4 points).
 *
 * Any config change alters the fingerprint, and the test fails until this is rerun.
 */
export const CALIBRATION = {
  fingerprint: 'cb5524c2',
  date: '2026-11-28',
  featureMean: 89.66,
  featureSd: 230.2,
  featureCappedRate: 0.0032,
  /**
   * Feature buy: mean win of its trigger spin (a base spin topped up to three
   * scatters), in stakes. 2×10⁷ spins, se 0.0002; measured 2026-11-29.
   */
  buyTriggerSpin: 0.2628,
  base: {
    rtp: 0.963,
    se: 0.000414,
    ci95: [0.96219, 0.96381],
    paidSpin: 0.5483,
    triggerOneIn: 216.2,
    hitRate: 0.2846,
    plainSdPerRound: 16.89,
  },
  ante: {
    rtp: 0.9627,
    se: 0.000498,
    ci95: [0.96176, 0.96372],
    paidSpin: 0.5398,
    triggerOneIn: 135.2,
    hitRate: 0.2823,
    plainSdPerRound: 17.04,
  },
} as const
