export const MIN_RATE = 0.25;
export const MAX_RATE = 4;
export const FALLBACK_FRAME_DURATION = 1 / 30;

export interface TimeRange {
  start: number;
  end: number;
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

// サイトが 1.1 倍のような半端な値にしていても、刻みの格子に乗せてから1段動かす
export function stepOnGrid(current: number, step: number, direction: 1 | -1): number {
  const ratio = current / step;
  const next =
    direction > 0 ? (Math.floor(ratio + 1e-9) + 1) * step : (Math.ceil(ratio - 1e-9) - 1) * step;
  return round6(next);
}

export function stepVolume(
  volume: number,
  muted: boolean,
  delta: number,
): { volume: number; muted: boolean } {
  const next = clamp(stepOnGrid(volume, Math.abs(delta), delta > 0 ? 1 : -1), 0, 1);
  return { volume: next, muted: delta > 0 ? false : muted };
}

export function stepRate(rate: number, delta: number): number {
  return clamp(stepOnGrid(rate, Math.abs(delta), delta > 0 ? 1 : -1), MIN_RATE, MAX_RATE);
}

// ライブ配信は duration が Infinity なので、seekable の範囲を使う
export function seekableRange(duration: number, seekable: readonly TimeRange[]): TimeRange | null {
  if (Number.isFinite(duration) && duration > 0) return { start: 0, end: duration };
  if (seekable.length === 0) return null;
  const start = seekable[0].start;
  const end = seekable[seekable.length - 1].end;
  return end > start ? { start, end } : null;
}

export function bufferedEndAround(time: number, buffered: readonly TimeRange[]): number | null {
  for (const r of buffered) {
    if (r.start <= time + 0.5 && time <= r.end) return r.end;
  }
  return null;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function formatRate(rate: number): string {
  return `${round6(rate)}x`;
}

// frameStart は送り先フレームの表示開始時刻。境目ちょうどに合わせると前のフレームが出ることがあるので、
// 実際にはフレームの真ん中へシークする
export function frameStep(
  baseFrameStart: number,
  frames: number,
  frameDuration: number,
): { frameStart: number; seekTo: number } {
  const frameStart = Math.max(0, baseFrameStart + frames * frameDuration);
  return { frameStart, seekTo: frameStart + frameDuration / 2 };
}

export function snapToFrameStart(time: number, frameDuration: number): number {
  return Math.floor(time / frameDuration + 1e-6) * frameDuration;
}

// requestVideoFrameCallback で表示されたフレームの mediaTime を受け取り、1フレームの長さを推定する。
// フレーム落ちで間隔が倍になる回があっても中央値なら引きずられない
export class FrameDurationEstimator {
  private last: number | null = null;
  private samples: number[] = [];

  constructor(private readonly maxSamples = 60) {}

  push(mediaTime: number): void {
    if (this.last !== null) {
      const dt = mediaTime - this.last;
      if (dt > 0.002 && dt < 0.2) {
        this.samples.push(dt);
        if (this.samples.length > this.maxSamples) this.samples.shift();
      }
    }
    this.last = mediaTime;
  }

  // シークや一時停止をまたいだ2点の差は1フレームではないので、つながりを切る
  break(): void {
    this.last = null;
  }

  estimate(): number | null {
    if (this.samples.length < 5) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
}
