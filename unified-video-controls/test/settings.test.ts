import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, MAX_HIDE_DELAY_MS, normalizeSettings } from "../src/settings";

describe("normalizeSettings", () => {
  it("保存値が無ければ既定値になる", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings("broken")).toEqual(DEFAULT_SETTINGS);
  });

  it("返した値を書き換えても既定値は変わらない", () => {
    const a = normalizeSettings(undefined);
    a.seek.none.value = 99;
    a.enabledDomains.push("example.com");
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it("修飾キーごとのシーク量を読み、足りない分は既定値で埋める", () => {
    const s = normalizeSettings({ seek: { ctrl: { unit: "seconds", value: 15 } } });
    expect(s.seek.ctrl).toEqual({ unit: "seconds", value: 15 });
    expect(s.seek.none).toEqual(DEFAULT_SETTINGS.seek.none);
  });

  it("フレーム数は1以上の整数に丸める", () => {
    const s = normalizeSettings({
      seek: { shift: { unit: "frames", value: 2.6 }, alt: { unit: "frames", value: 0.2 } },
    });
    expect(s.seek.shift).toEqual({ unit: "frames", value: 3 });
    expect(s.seek.alt).toEqual({ unit: "frames", value: 1 });
  });

  it("知らない単位や負の値は既定値に戻す", () => {
    const s = normalizeSettings({ seek: { none: { unit: "minutes", value: -3 } } });
    expect(s.seek.none).toEqual(DEFAULT_SETTINGS.seek.none);
  });

  it("隠すまでの時間は 0 以上、上限以下に収める", () => {
    const s = normalizeSettings({
      hideDelays: { idleOnVideoMs: 0, leftVideoMs: -1, leftWindowMs: 10 ** 9 },
    });
    expect(s.hideDelays).toEqual({
      idleOnVideoMs: 0,
      leftVideoMs: DEFAULT_SETTINGS.hideDelays.leftVideoMs,
      leftWindowMs: MAX_HIDE_DELAY_MS,
    });
  });

  it("ドメインの一覧は正規化される。空配列はそのまま空にする", () => {
    const s = normalizeSettings({ enabledDomains: ["https://www.Example.com/a"], passClickDomains: [] });
    expect(s.enabledDomains).toEqual(["www.example.com"]);
    expect(s.passClickDomains).toEqual([]);
  });
});
