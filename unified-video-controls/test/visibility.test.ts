import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HideDelays } from "../src/settings";
import { ControllerVisibility } from "../src/visibility";

function setup(delays: HideDelays = { idleOnVideoMs: 2000, leftVideoMs: 500, leftWindowMs: 0 }, keep = true) {
  const changes: boolean[] = [];
  const v = new ControllerVisibility({
    delays: () => delays,
    keepVisibleWhilePaused: () => keep,
    onChange: (x) => changes.push(x),
  });
  return { v, changes };
}

describe("ControllerVisibility", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("再生中、動画の上でカーソルが止まると idleOnVideoMs 後に隠れる", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    expect(v.isVisible).toBe(true);
    vi.advanceTimersByTime(1999);
    expect(v.isVisible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(v.isVisible).toBe(false);
  });

  it("カーソルを動かし続けている間は隠れない", () => {
    const { v } = setup();
    v.setPaused(false);
    for (let i = 0; i < 5; i++) {
      v.pointerMovedOnVideo();
      vi.advanceTimersByTime(1500);
    }
    expect(v.isVisible).toBe(true);
  });

  it("動画の外に出ると leftVideoMs 後に隠れる", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.pointerLeftVideo();
    vi.advanceTimersByTime(499);
    expect(v.isVisible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(v.isVisible).toBe(false);
  });

  it("ウィンドウから離れると leftWindowMs（0 ならすぐ）で隠れる", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.leftWindow();
    expect(v.isVisible).toBe(false);
  });

  it("離れたあとでも、動画の上でカーソルを動かせばまた出る", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.leftWindow();
    v.pointerMovedOnVideo();
    expect(v.isVisible).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(v.isVisible).toBe(false);
  });

  it("一時停止中は出したままにする", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    vi.advanceTimersByTime(2000);
    expect(v.isVisible).toBe(false);
    v.setPaused(true);
    expect(v.isVisible).toBe(true);
    v.leftWindow();
    vi.advanceTimersByTime(60_000);
    expect(v.isVisible).toBe(true);
  });

  it("一時停止中も隠す設定なら、止めても出しっぱなしにしない", () => {
    const { v } = setup(undefined, false);
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.setPaused(true);
    vi.advanceTimersByTime(2000);
    expect(v.isVisible).toBe(false);
  });

  it("再生を再開すると、今いる場所に応じた時間で隠れる", () => {
    const { v } = setup();
    v.pointerMovedOnVideo();
    v.pointerLeftVideo();
    vi.advanceTimersByTime(10_000);
    expect(v.isVisible).toBe(true);
    v.setPaused(false);
    vi.advanceTimersByTime(500);
    expect(v.isVisible).toBe(false);
  });

  it("コントローラの上にカーソルがある間は隠れない", () => {
    const { v } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.setOverControls(true);
    vi.advanceTimersByTime(10_000);
    expect(v.isVisible).toBe(true);
    v.setOverControls(false);
    vi.advanceTimersByTime(2000);
    expect(v.isVisible).toBe(false);
  });

  it("キー操作で出して、今いる場所に応じた時間で隠れる", () => {
    const { v } = setup();
    v.setPaused(false);
    v.poke();
    expect(v.isVisible).toBe(true);
    vi.advanceTimersByTime(500);
    expect(v.isVisible).toBe(false);
  });

  it("表示が変わったときだけ onChange を呼ぶ", () => {
    const { v, changes } = setup();
    v.setPaused(false);
    v.pointerMovedOnVideo();
    v.pointerMovedOnVideo();
    vi.advanceTimersByTime(2000);
    expect(changes).toEqual([true, false]);
  });
});
