import { normalizeDomainList } from "./domains";

export type SeekUnit = "off" | "seconds" | "frames";

export interface SeekAmount {
  unit: SeekUnit;
  value: number;
}

export const SEEK_MODIFIERS = ["none", "ctrl", "shift", "alt"] as const;
export type SeekModifier = (typeof SEEK_MODIFIERS)[number];

export interface HideDelays {
  idleOnVideoMs: number;
  leftVideoMs: number;
  leftWindowMs: number;
}

export interface Settings {
  seek: Record<SeekModifier, SeekAmount>;
  hideDelays: HideDelays;
  keepVisibleWhilePaused: boolean;
  enabledDomains: string[];
  passClickDomains: string[];
}

export const MAX_HIDE_DELAY_MS = 60_000;
export const MAX_SEEK_SECONDS = 3600;
export const MAX_SEEK_FRAMES = 600;

export const DEFAULT_SETTINGS: Settings = {
  seek: {
    none: { unit: "seconds", value: 5 },
    ctrl: { unit: "seconds", value: 30 },
    shift: { unit: "frames", value: 1 },
    // Windows・Linux の Chrome では Alt+←→ が「戻る・進む」なので、既定では奪わない
    alt: { unit: "off", value: 10 },
  },
  hideDelays: {
    idleOnVideoMs: 2000,
    leftVideoMs: 500,
    leftWindowMs: 0,
  },
  keepVisibleWhilePaused: true,
  enabledDomains: [],
  passClickDomains: [],
};

type Obj = Record<string, unknown>;

function isObject(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function finiteNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function normalizeSeekAmount(raw: unknown, fallback: SeekAmount): SeekAmount {
  if (!isObject(raw)) return { ...fallback };
  const unit: SeekUnit =
    raw.unit === "off" || raw.unit === "seconds" || raw.unit === "frames" ? raw.unit : fallback.unit;
  const n = finiteNumber(raw.value);
  let value = n !== null && n > 0 ? n : fallback.value;
  if (unit === "frames") value = Math.min(MAX_SEEK_FRAMES, Math.max(1, Math.round(value)));
  else value = Math.min(MAX_SEEK_SECONDS, value);
  return { unit, value };
}

function normalizeDelay(raw: unknown, fallback: number): number {
  const n = finiteNumber(raw);
  if (n === null || n < 0) return fallback;
  return Math.min(MAX_HIDE_DELAY_MS, Math.round(n));
}

export function normalizeSettings(raw: unknown): Settings {
  const r = isObject(raw) ? raw : {};
  const seekRaw = isObject(r.seek) ? r.seek : {};
  const delaysRaw = isObject(r.hideDelays) ? r.hideDelays : {};
  const d = DEFAULT_SETTINGS;

  const seek = {} as Record<SeekModifier, SeekAmount>;
  for (const m of SEEK_MODIFIERS) seek[m] = normalizeSeekAmount(seekRaw[m], d.seek[m]);

  return {
    seek,
    hideDelays: {
      idleOnVideoMs: normalizeDelay(delaysRaw.idleOnVideoMs, d.hideDelays.idleOnVideoMs),
      leftVideoMs: normalizeDelay(delaysRaw.leftVideoMs, d.hideDelays.leftVideoMs),
      leftWindowMs: normalizeDelay(delaysRaw.leftWindowMs, d.hideDelays.leftWindowMs),
    },
    keepVisibleWhilePaused:
      typeof r.keepVisibleWhilePaused === "boolean" ? r.keepVisibleWhilePaused : d.keepVisibleWhilePaused,
    enabledDomains: Array.isArray(r.enabledDomains)
      ? normalizeDomainList(r.enabledDomains)
      : [...d.enabledDomains],
    passClickDomains: Array.isArray(r.passClickDomains)
      ? normalizeDomainList(r.passClickDomains)
      : [...d.passClickDomains],
  };
}
