import { describe, expect, it } from "vitest";
import { PeakHold, amplitudeToDb, formatDb, meterFraction, peakAndRms } from "../src/audio-level";

describe("amplitudeToDb", () => {
  it("振幅 1 が 0 dB、0.5 が約 -6 dB、0 は -∞", () => {
    expect(amplitudeToDb(1)).toBe(0);
    expect(amplitudeToDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(amplitudeToDb(0)).toBe(-Infinity);
  });
});

describe("meterFraction", () => {
  it("-60 dB が左端、0 dB が右端", () => {
    expect(meterFraction(-60)).toBe(0);
    expect(meterFraction(-30)).toBe(0.5);
    expect(meterFraction(0)).toBe(1);
  });

  it("範囲の外と -∞ は端に寄せる", () => {
    expect(meterFraction(-90)).toBe(0);
    expect(meterFraction(3)).toBe(1);
    expect(meterFraction(-Infinity)).toBe(0);
  });
});

describe("formatDb", () => {
  it("小数1桁で、0 を超える分には + を付ける", () => {
    expect(formatDb(-18.06)).toBe("-18.1 dB");
    expect(formatDb(0.34)).toBe("+0.3 dB");
    expect(formatDb(0)).toBe("0.0 dB");
    expect(formatDb(-Infinity)).toBe("-∞ dB");
  });
});

describe("peakAndRms", () => {
  it("ピークは絶対値の最大、RMS は二乗平均の平方根", () => {
    const r = peakAndRms([0.5, -1, 0.5, 0]);
    expect(r.peak).toBe(1);
    expect(r.rms).toBeCloseTo(Math.sqrt(1.5 / 4), 6);
  });

  it("空なら 0", () => {
    expect(peakAndRms([])).toEqual({ peak: 0, rms: 0 });
  });
});

describe("PeakHold", () => {
  it("大きい値はすぐ反映し、しばらく保つ", () => {
    const h = new PeakHold(1500, 20);
    expect(h.update(-10, 0)).toBe(-10);
    expect(h.update(-30, 1000)).toBe(-10);
    expect(h.update(-30, 1500)).toBe(-10);
  });

  it("保つ時間を過ぎたら 1 秒に 20 dB ずつ下がり、今の値より下には行かない", () => {
    const h = new PeakHold(1500, 20);
    h.update(-10, 0);
    expect(h.update(-40, 2000)).toBeCloseTo(-20, 6);
    expect(h.update(-40, 3500)).toBe(-40);
  });

  it("下がっている途中でも、新しく大きい値が来れば上がる", () => {
    const h = new PeakHold(1500, 20);
    h.update(-10, 0);
    h.update(-40, 2000);
    expect(h.update(-5, 2100)).toBe(-5);
  });
});
