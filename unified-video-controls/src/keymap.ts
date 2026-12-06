import type { SeekAmount, SeekModifier } from "./settings";

export const VOLUME_STEP = 0.05;
export const RATE_STEP = 0.25;

export type Action =
  | { type: "seek"; unit: "seconds" | "frames"; amount: number }
  | { type: "volume"; delta: number }
  | { type: "toggleMute" }
  | { type: "rate"; delta: number }
  | { type: "toggleFullscreen" }
  | { type: "toggleSuspend" }
  | { type: "toggleDebug" }
  | { type: "toggleMeter" };

export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
}

export interface TargetDescriptor {
  tagName: string;
  type?: string | null;
  isContentEditable: boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

// 文字入力中のキーは奪わない。range（サイトのシークバー）やボタンにフォーカスがあるときは奪う
export function isTextEntryTarget(t: TargetDescriptor): boolean {
  if (t.isContentEditable) return true;
  const tag = t.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUT_TYPES.has((t.type ?? "text").toLowerCase());
  return false;
}

function arrowModifier(e: KeyInput): SeekModifier | null {
  if (e.metaKey) return null;
  const pressed = [e.ctrlKey, e.shiftKey, e.altKey].filter(Boolean).length;
  if (pressed > 1) return null;
  if (e.ctrlKey) return "ctrl";
  if (e.shiftKey) return "shift";
  if (e.altKey) return "alt";
  return "none";
}

export function resolveAction(e: KeyInput, seek: Record<SeekModifier, SeekAmount>): Action | null {
  if (e.isComposing) return null;

  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const mod = arrowModifier(e);
    if (!mod) return null;
    const amount = seek[mod];
    if (amount.unit === "off" || !(amount.value > 0)) return null;
    const sign = e.key === "ArrowRight" ? 1 : -1;
    return { type: "seek", unit: amount.unit, amount: sign * amount.value };
  }

  const noModifier = !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;

  if ((e.key === "ArrowUp" || e.key === "ArrowDown") && noModifier) {
    return { type: "volume", delta: e.key === "ArrowUp" ? VOLUME_STEP : -VOLUME_STEP };
  }

  // US 配列でも JIS 配列でも Shift+, が「<」、Shift+. が「>」になる
  if ((e.key === "<" || e.key === ">") && !e.ctrlKey && !e.altKey && !e.metaKey) {
    return { type: "rate", delta: e.key === ">" ? RATE_STEP : -RATE_STEP };
  }

  if (noModifier) {
    const k = e.key.toLowerCase();
    if (k === "m") return { type: "toggleMute" };
    if (k === "f") return { type: "toggleFullscreen" };
    if (k === "o") return { type: "toggleSuspend" };
    if (k === "i") return { type: "toggleDebug" };
    if (k === "v") return { type: "toggleMeter" };
  }

  return null;
}
