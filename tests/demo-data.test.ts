import { describe, expect, test } from "bun:test";
import { SAMPLE_DATA_NOTICE, sampleOffset, sampleUnit } from "../src/lib/demo-data";

describe("sample data stays stable", () => {
  test("the same pair always gives the same number", () => {
    // Regression: the admin and rider consoles used Math.random(), so their
    // numbers changed on every render and React reported a hydration mismatch.
    expect(sampleUnit(23, 0)).toBe(sampleUnit(23, 0));
    expect(sampleUnit(11, 6)).toBe(sampleUnit(11, 6));
    expect(sampleOffset(23, 4, 4000)).toBe(sampleOffset(23, 4, 4000));
  });

  test("values stay in [0, 1) for a whole series", () => {
    for (let i = 0; i < 50; i += 1) {
      const value = sampleUnit(7, i);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  test("different seed or index changes the value", () => {
    expect(sampleUnit(23, 0)).not.toBe(sampleUnit(24, 0));
    expect(sampleUnit(23, 0)).not.toBe(sampleUnit(23, 1));
  });

  test("offset stays inside the requested spread", () => {
    for (let i = 0; i < 20; i += 1) {
      const offset = sampleOffset(11, i, 90);
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset).toBeLessThanOrEqual(90);
    }
  });

  test("the notice names the demo data honestly", () => {
    expect(SAMPLE_DATA_NOTICE).toContain("Sample data");
    expect(SAMPLE_DATA_NOTICE).toContain("no live");
  });
});
