import { describe, expect, it } from "vitest";
import {
  fullscreenTargetIndex,
  intersect,
  pickTargetIndex,
  playerRootIndex,
  type Rect,
  type TargetCandidate,
} from "../src/geometry";

const r = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });

describe("intersect", () => {
  it("重なる部分を返す", () => {
    expect(intersect(r(0, 0, 100, 100), r(50, 50, 100, 100))).toEqual(r(50, 50, 50, 50));
  });

  it("重ならなければ null", () => {
    expect(intersect(r(0, 0, 10, 10), r(10, 0, 10, 10))).toBeNull();
  });
});

describe("fullscreenTargetIndex", () => {
  const video = r(100, 100, 640, 360);

  it("同じ大きさの祖先が続く限り外側を選ぶ", () => {
    expect(fullscreenTargetIndex(video, [r(100, 100, 640, 360), r(101, 100, 640, 361), r(0, 0, 1000, 800)])).toBe(1);
  });

  it("途中で大きさが変わったら、その先に同じ大きさの祖先があっても選ばない", () => {
    expect(fullscreenTargetIndex(video, [r(100, 100, 640, 400), r(100, 100, 640, 360)])).toBe(-1);
  });

  it("同じ大きさの祖先が無ければ -1", () => {
    expect(fullscreenTargetIndex(video, [r(0, 0, 1000, 800)])).toBe(-1);
  });
});

describe("playerRootIndex", () => {
  const video = r(100, 100, 640, 360);

  it("下にコントローラ分の高さがある外枠までをプレイヤーとみなす", () => {
    expect(playerRootIndex(video, [r(100, 100, 640, 360), r(100, 100, 640, 400), r(0, 0, 1920, 3000)])).toBe(1);
  });

  it("video を含まない祖先で止まる", () => {
    expect(playerRootIndex(video, [r(100, 100, 320, 360)])).toBe(-1);
  });
});

describe("pickTargetIndex", () => {
  const base: TargetCandidate = { visibleRect: r(0, 0, 100, 100), hovered: false, lastInteractionAt: 0, playing: false };

  it("ホバー中のものを最優先する", () => {
    expect(
      pickTargetIndex([
        { ...base, lastInteractionAt: 10, playing: true },
        { ...base, hovered: true },
      ]),
    ).toBe(1);
  });

  it("ホバーが無ければ最後に触ったもの", () => {
    expect(
      pickTargetIndex([
        { ...base, lastInteractionAt: 5 },
        { ...base, lastInteractionAt: 9 },
        { ...base, playing: true, visibleRect: r(0, 0, 999, 999) },
      ]),
    ).toBe(1);
  });

  it("触ったものが無ければ、再生中で一番大きく見えているもの", () => {
    expect(
      pickTargetIndex([
        { ...base, visibleRect: r(0, 0, 999, 999) },
        { ...base, playing: true, visibleRect: r(0, 0, 200, 200) },
        { ...base, playing: true, visibleRect: r(0, 0, 300, 300) },
      ]),
    ).toBe(2);
  });

  it("画面に見えていないものは選ばない", () => {
    expect(pickTargetIndex([{ ...base, hovered: true, visibleRect: null }])).toBe(-1);
  });
});
