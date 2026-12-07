import { describe, expect, it } from "vitest";
import { isTextEntryTarget, resolveAction, type KeyInput } from "../src/keymap";
import { DEFAULT_SETTINGS, type SeekAmount, type SeekModifier } from "../src/settings";

const seek: Record<SeekModifier, SeekAmount> = {
  none: { unit: "seconds", value: 5 },
  ctrl: { unit: "seconds", value: 30 },
  shift: { unit: "frames", value: 1 },
  alt: { unit: "off", value: 10 },
};

function key(k: string, mods: Partial<KeyInput> = {}): KeyInput {
  return { key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods };
}

describe("resolveAction: 左右キー", () => {
  it("修飾キーなし", () => {
    expect(resolveAction(key("ArrowRight"), seek)).toEqual({ type: "seek", unit: "seconds", amount: 5 });
    expect(resolveAction(key("ArrowLeft"), seek)).toEqual({ type: "seek", unit: "seconds", amount: -5 });
  });

  it("修飾キーごとに別の量を使う", () => {
    expect(resolveAction(key("ArrowRight", { ctrlKey: true }), seek)).toEqual({
      type: "seek",
      unit: "seconds",
      amount: 30,
    });
    expect(resolveAction(key("ArrowLeft", { shiftKey: true }), seek)).toEqual({
      type: "seek",
      unit: "frames",
      amount: -1,
    });
  });

  it("未割り当ての修飾キーは奪わない", () => {
    expect(resolveAction(key("ArrowLeft", { altKey: true }), seek)).toBeNull();
  });

  it("修飾キーを2つ以上押しているときと Meta のときは奪わない", () => {
    expect(resolveAction(key("ArrowLeft", { ctrlKey: true, shiftKey: true }), seek)).toBeNull();
    expect(resolveAction(key("ArrowLeft", { metaKey: true }), seek)).toBeNull();
  });

  it("既定の設定では Alt+← を奪わない", () => {
    expect(resolveAction(key("ArrowLeft", { altKey: true }), DEFAULT_SETTINGS.seek)).toBeNull();
  });
});

describe("resolveAction: そのほかのキー", () => {
  it("上下キーで 5% ずつ音量を変える", () => {
    expect(resolveAction(key("ArrowUp"), seek)).toEqual({ type: "volume", delta: 0.05 });
    expect(resolveAction(key("ArrowDown"), seek)).toEqual({ type: "volume", delta: -0.05 });
  });

  it("修飾キー付きの上下キーは奪わない", () => {
    expect(resolveAction(key("ArrowUp", { shiftKey: true }), seek)).toBeNull();
  });

  it("Shift+< と Shift+> で再生速度を 0.25 ずつ変える", () => {
    expect(resolveAction(key(">", { shiftKey: true }), seek)).toEqual({ type: "rate", delta: 0.25 });
    expect(resolveAction(key("<", { shiftKey: true }), seek)).toEqual({ type: "rate", delta: -0.25 });
  });

  it("Ctrl+Shift+> は奪わない", () => {
    expect(resolveAction(key(">", { shiftKey: true, ctrlKey: true }), seek)).toBeNull();
  });

  it("m でミュート、f で全画面。Caps Lock 中の大文字も同じに扱う", () => {
    expect(resolveAction(key("m"), seek)).toEqual({ type: "toggleMute" });
    expect(resolveAction(key("F"), seek)).toEqual({ type: "toggleFullscreen" });
  });

  it("o で覆いの停止、i でデバッグ情報、v で音量計", () => {
    expect(resolveAction(key("o"), seek)).toEqual({ type: "toggleSuspend" });
    expect(resolveAction(key("i"), seek)).toEqual({ type: "toggleDebug" });
    expect(resolveAction(key("v"), seek)).toEqual({ type: "toggleMeter" });
  });

  it("Ctrl+O や Shift+I は奪わない", () => {
    expect(resolveAction(key("o", { ctrlKey: true }), seek)).toBeNull();
    expect(resolveAction(key("I", { shiftKey: true }), seek)).toBeNull();
  });

  it("Shift+M や Ctrl+F は奪わない", () => {
    expect(resolveAction(key("M", { shiftKey: true }), seek)).toBeNull();
    expect(resolveAction(key("f", { ctrlKey: true }), seek)).toBeNull();
  });

  it("IME で変換中のキーは奪わない", () => {
    expect(resolveAction(key("ArrowLeft", { isComposing: true }), seek)).toBeNull();
  });

  it("関係ないキーは null", () => {
    expect(resolveAction(key(" "), seek)).toBeNull();
    expect(resolveAction(key("k"), seek)).toBeNull();
  });
});

describe("isTextEntryTarget", () => {
  it.each([
    [{ tagName: "INPUT", type: "text", isContentEditable: false }, true],
    [{ tagName: "input", type: null, isContentEditable: false }, true],
    [{ tagName: "INPUT", type: "search", isContentEditable: false }, true],
    [{ tagName: "TEXTAREA", isContentEditable: false }, true],
    [{ tagName: "SELECT", isContentEditable: false }, true],
    [{ tagName: "DIV", isContentEditable: true }, true],
    [{ tagName: "INPUT", type: "range", isContentEditable: false }, false],
    [{ tagName: "INPUT", type: "checkbox", isContentEditable: false }, false],
    [{ tagName: "BUTTON", isContentEditable: false }, false],
    [{ tagName: "VIDEO", isContentEditable: false }, false],
  ])("%o → %s", (desc, expected) => {
    expect(isTextEntryTarget(desc)).toBe(expected);
  });
});
