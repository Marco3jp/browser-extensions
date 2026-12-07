import { clamp } from "./media-math";

export const METER_FLOOR_DB = -60;

export function amplitudeToDb(amplitude: number): number {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity;
}

// 音量計の目盛りは METER_FLOOR_DB〜0 dB。0 dB を超える分（浮動小数のサンプルでは起こりうる）は端に張り付ける
export function meterFraction(db: number, floor = METER_FLOOR_DB): number {
  if (!Number.isFinite(db)) return 0;
  return clamp((db - floor) / -floor, 0, 1);
}

export function formatDb(db: number): string {
  if (!Number.isFinite(db) || db < -99) return "-∞ dB";
  const v = Math.round(db * 10) / 10;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;
}

export function peakAndRms(samples: ArrayLike<number>): { peak: number; rms: number } {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const a = Math.abs(x);
    if (a > peak) peak = a;
    sum += x * x;
  }
  return { peak, rms: samples.length ? Math.sqrt(sum / samples.length) : 0 };
}

// 一番大きかった値をしばらく残し、その後ゆっくり下げる。0 dB にどれだけ近づいたかを目で追えるようにするため
export class PeakHold {
  private value = -Infinity;
  private heldAt = 0;

  constructor(
    private readonly holdMs = 1500,
    private readonly fallDbPerSec = 20,
  ) {}

  update(db: number, now: number): number {
    if (db >= this.value) {
      this.value = db;
      this.heldAt = now;
      return this.value;
    }
    const elapsed = now - this.heldAt - this.holdMs;
    if (elapsed > 0) {
      const fallen = this.value - (elapsed / 1000) * this.fallDbPerSec;
      this.value = Math.max(db, fallen);
      if (this.value === db) this.heldAt = now;
      else this.heldAt = now - this.holdMs;
    }
    return this.value;
  }

  reset(): void {
    this.value = -Infinity;
    this.heldAt = 0;
  }
}
