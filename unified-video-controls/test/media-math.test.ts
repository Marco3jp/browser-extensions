import { describe, expect, it } from "vitest";
import {
  FrameDurationEstimator,
  bufferedEndAround,
  formatRate,
  formatTime,
  frameStep,
  seekableRange,
  snapToFrameStart,
  stepOnGrid,
  stepRate,
  stepVolume,
} from "../src/media-math";

describe("stepOnGrid", () => {
  it("格子に乗っている値は1段動かす", () => {
    expect(stepOnGrid(1, 0.25, 1)).toBe(1.25);
    expect(stepOnGrid(1, 0.25, -1)).toBe(0.75);
  });

  it("半端な値は格子に乗せてから動かす", () => {
    expect(stepOnGrid(1.1, 0.25, 1)).toBe(1.25);
    expect(stepOnGrid(1.1, 0.25, -1)).toBe(1);
  });

  it("浮動小数点の誤差で1段飛ばさない", () => {
    expect(stepOnGrid(0.15, 0.05, 1)).toBe(0.2);
    expect(stepOnGrid(0.15, 0.05, -1)).toBe(0.1);
    expect(stepOnGrid(0.3, 0.05, 1)).toBe(0.35);
  });
});

describe("stepVolume", () => {
  it("5% ずつ動き、0〜1 に収まる", () => {
    expect(stepVolume(0.5, false, 0.05)).toEqual({ volume: 0.55, muted: false });
    expect(stepVolume(1, false, 0.05)).toEqual({ volume: 1, muted: false });
    expect(stepVolume(0.02, false, -0.05)).toEqual({ volume: 0, muted: false });
  });

  it("ミュート中に上げるとミュートを解除する。下げてもミュートのまま", () => {
    expect(stepVolume(0.5, true, 0.05)).toEqual({ volume: 0.55, muted: false });
    expect(stepVolume(0.5, true, -0.05)).toEqual({ volume: 0.45, muted: true });
  });
});

describe("stepRate", () => {
  it("0.25 ずつ動き、0.25〜4 に収まる", () => {
    expect(stepRate(1, 0.25)).toBe(1.25);
    expect(stepRate(0.25, -0.25)).toBe(0.25);
    expect(stepRate(4, 0.25)).toBe(4);
  });
});

describe("seekableRange", () => {
  it("duration が分かっていれば 0〜duration", () => {
    expect(seekableRange(120, [])).toEqual({ start: 0, end: 120 });
  });

  it("ライブ配信では seekable の最初から最後まで", () => {
    expect(
      seekableRange(Infinity, [
        { start: 100, end: 200 },
        { start: 250, end: 300 },
      ]),
    ).toEqual({ start: 100, end: 300 });
  });

  it("シークできる範囲が無ければ null", () => {
    expect(seekableRange(NaN, [])).toBeNull();
    expect(seekableRange(Infinity, [{ start: 5, end: 5 }])).toBeNull();
  });
});

describe("bufferedEndAround", () => {
  it("再生位置を含む範囲の終わりを返す", () => {
    const ranges = [
      { start: 0, end: 10 },
      { start: 20, end: 40 },
    ];
    expect(bufferedEndAround(5, ranges)).toBe(10);
    expect(bufferedEndAround(25, ranges)).toBe(40);
    expect(bufferedEndAround(15, ranges)).toBeNull();
  });
});

describe("formatTime", () => {
  it.each([
    [0, "0:00"],
    [59.9, "0:59"],
    [61, "1:01"],
    [3600, "1:00:00"],
    [3725, "1:02:05"],
    [NaN, "--:--"],
    [Infinity, "--:--"],
  ])("%s → %s", (input, expected) => {
    expect(formatTime(input)).toBe(expected);
  });
});

describe("formatRate", () => {
  it("末尾のゼロを付けない", () => {
    expect(formatRate(1)).toBe("1x");
    expect(formatRate(1.25)).toBe("1.25x");
  });
});

describe("frameStep", () => {
  const dur = 1 / 30;

  it("送り先フレームの開始時刻と、その真ん中へのシーク位置を返す", () => {
    const r = frameStep(1, 1, dur);
    expect(r.frameStart).toBeCloseTo(1 + dur, 6);
    expect(r.seekTo).toBeCloseTo(1 + dur * 1.5, 6);
  });

  it("戻すときは 0 より前に行かない", () => {
    expect(frameStep(0, -1, dur).frameStart).toBe(0);
  });

  it("連続で送ると前の frameStart から積み上がる", () => {
    const a = frameStep(1, 1, dur);
    const b = frameStep(a.frameStart, 1, dur);
    expect(b.frameStart).toBeCloseTo(1 + 2 * dur, 6);
  });
});

describe("snapToFrameStart", () => {
  it("フレームの途中の時刻を、そのフレームの開始時刻に寄せる", () => {
    expect(snapToFrameStart(0.05, 1 / 30)).toBeCloseTo(1 / 30, 6);
    expect(snapToFrameStart(2 / 30, 1 / 30)).toBeCloseTo(2 / 30, 6);
  });
});

describe("FrameDurationEstimator", () => {
  it("サンプルが少ないうちは null", () => {
    const e = new FrameDurationEstimator();
    e.push(0);
    e.push(1 / 24);
    expect(e.estimate()).toBeNull();
  });

  it("フレーム落ちが混ざっても中央値で 1 フレームの長さを出す", () => {
    const e = new FrameDurationEstimator();
    const dur = 1 / 24;
    const times = [0, 1, 2, 4, 5, 6, 7, 9, 10, 11].map((i) => i * dur);
    for (const t of times) e.push(t);
    expect(e.estimate()).toBeCloseTo(dur, 6);
  });

  it("シークで大きく飛んだ差や、break() をまたいだ差は数えない", () => {
    const e = new FrameDurationEstimator();
    const dur = 1 / 60;
    for (let i = 0; i < 6; i++) e.push(i * dur);
    e.push(30);
    e.break();
    e.push(30.1);
    for (let i = 1; i < 6; i++) e.push(30.1 + i * dur);
    expect(e.estimate()).toBeCloseTo(dur, 6);
  });
});
