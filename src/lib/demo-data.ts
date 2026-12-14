/**
 * Deterministic sample data for the admin and rider consoles.
 *
 * Those two pages are presentation-only demos: they read no order, no payment
 * and no account. Their numbers must still be stable, because a value that
 * changes on every render both looks broken and can break hydration. A small
 * integer hash gives the same number for the same (seed, index) pair, so a
 * chart keeps its shape between renders and between server and browser.
 *
 * Nothing here is a metric. The pages that use it say so on screen.
 */

/** Shown on every console that draws its numbers from this module. */
export const SAMPLE_DATA_NOTICE =
  "Sample data — this console is a demo layout. It reads no live orders, payments or accounts.";

/** A stable number in [0, 1) for a (seed, index) pair. */
export function sampleUnit(seed: number, index: number): number {
  const s = Math.trunc(seed) | 0;
  const i = Math.trunc(index) | 0;
  // 32-bit mix; the constants are the standard xorshift multipliers.
  let h = Math.imul(s ^ 0x9e3779b9, 0x85ebca6b);
  h ^= Math.imul(i + 0x165667b1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** `base + spread * sampleUnit(seed, index)`, rounded like the old values. */
export function sampleOffset(seed: number, index: number, spread: number): number {
  return Math.round(sampleUnit(seed, index) * spread);
}
