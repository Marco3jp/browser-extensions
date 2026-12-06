import { matchingDomains } from "../domains";
import { area, pickTargetIndex } from "../geometry";
import { isTextEntryTarget, resolveAction, type Action } from "../keymap";
import type { FrameStatus, Message, RunResponse } from "../messages";
import { normalizeSettings, type Settings } from "../settings";
import {
  loadSettings,
  onSettingsChanged,
} from "../storage";
import { collectVideos, keyTargetDescriptor } from "./dom";
import { VideoOverlay, type OverlayContext } from "./overlay";

const SCAN_DEBOUNCE_MS = 200;
// MutationObserver は shadow root の中の変化を拾えないので、定期的に全体を見直す
const SCAN_INTERVAL_MS = 2000;
const STATUS_THROTTLE_MS = 300;

const isTop = window === window.top;
const host = location.hostname;

let settings: Settings = normalizeSettings(undefined);
let enabled = true;

const overlays = new Map<HTMLVideoElement, VideoOverlay>();
const remoteFrames = new Map<number, FrameStatus>();
const consumedKeyCodes = new Set<string>();

// 全画面に切り替わる途中は、板を全画面の要素の中へ移し終えるまでカーソルの下がサイトのプレイヤーになり、
// ブラウザがプレイヤーに mouseenter などを送ってサイトのコントローラが出てしまう。その間はページ全体で止める
const FULLSCREEN_SETTLE_MS = 150;
let holdInputUntil = 0;
let suspended = false;

function holdInputEvents(ms: number): void {
  holdInputUntil = ms > 0 ? performance.now() + ms : 0;
}

const ctx: OverlayContext = {
  settings: () => settings,
  holdInputEvents,
  passClick: () => matchingDomains(host, settings.passClickDomains).length > 0,
};

// content script は使うサイトにだけ登録されるが、開いた後に設定から外されたときはここで止める
function enabledHere(): boolean {
  return matchingDomains(host, settings.enabledDomains).length > 0;
}

// --- 動画を探す ---

let scanTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleScan(): void {
  if (scanTimer !== null) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    scan();
  }, SCAN_DEBOUNCE_MS);
}

function scan(): void {
  if (!enabled) return;
  const found = new Set<HTMLVideoElement>();
  collectVideos(document, found);
  for (const v of found) {
    if (overlays.has(v)) continue;
    const overlay = new VideoOverlay(v, ctx);
    if (suspended) overlay.setSuspended(true);
    overlays.set(v, overlay);
  }
  ensureLoop();
}

// --- 毎フレームの位置合わせ ---

let rafId = 0;

function ensureLoop(): void {
  if (rafId === 0 && enabled && overlays.size > 0) rafId = requestAnimationFrame(frame);
}

function frame(): void {
  rafId = 0;
  for (const [video, overlay] of overlays) {
    if (!video.isConnected) {
      overlay.dispose();
      overlays.delete(video);
      continue;
    }
    overlay.sync();
  }
  reportFrameStatus();
  ensureLoop();
}

function teardown(): void {
  for (const o of overlays.values()) o.dispose();
  overlays.clear();
  reportFrameStatus();
}

// --- 対象の動画を選ぶ ---

function bestLocal(): VideoOverlay | null {
  const list = [...overlays.values()].filter((o) => o.eligible);
  const i = pickTargetIndex(
    list.map((o) => ({
      visibleRect: o.visibleRect,
      hovered: o.hovered,
      lastInteractionAt: o.lastInteractionAt,
      playing: !o.video.paused,
    })),
  );
  return i >= 0 ? list[i] : null;
}

function bestRemote(): { frameId: number; status: FrameStatus } | null {
  let best: { frameId: number; status: FrameStatus } | null = null;
  for (const [frameId, status] of remoteFrames) {
    if (
      !best ||
      status.lastInteractionAt > best.status.lastInteractionAt ||
      (status.lastInteractionAt === best.status.lastInteractionAt && status.area > best.status.area)
    ) {
      best = { frameId, status };
    }
  }
  return best;
}

type Target = { kind: "local"; overlay: VideoOverlay } | { kind: "remote"; frameId: number };

function chooseTarget(): Target | null {
  const local = bestLocal();
  if (local?.hovered) return { kind: "local", overlay: local };
  const remote = isTop ? bestRemote() : null;
  if (!remote) return local ? { kind: "local", overlay: local } : null;
  if (!local) return { kind: "remote", frameId: remote.frameId };
  if (remote.status.lastInteractionAt > local.lastInteractionAt) return { kind: "remote", frameId: remote.frameId };
  if (local.lastInteractionAt > 0) return { kind: "local", overlay: local };
  return area(local.visibleRect) >= remote.status.area
    ? { kind: "local", overlay: local }
    : { kind: "remote", frameId: remote.frameId };
}

function relay(frameId: number, action: Action): void {
  chrome.runtime
    .sendMessage<Message, RunResponse>({ type: "uvc:relay", frameId, action })
    .then((res) => {
      if (!res?.ok) remoteFrames.delete(frameId);
    })
    .catch(() => remoteFrames.delete(frameId));
}

// --- キー入力 ---

function onKeyDown(e: KeyboardEvent): void {
  if (!enabled) return;
  const desc = keyTargetDescriptor(e);
  if (desc && isTextEntryTarget(desc)) return;
  const action = resolveAction(e, settings.seek);
  if (!action) return;
  // 止めている間は、戻すためのキー以外はサイトに渡す
  if (suspended && action.type !== "toggleSuspend") return;
  const target = chooseTarget();
  if (!target) return;

  e.preventDefault();
  e.stopImmediatePropagation();
  consumedKeyCodes.add(e.code);
  if (action.type === "toggleSuspend") requestSuspend(!suspended);
  else if (target.kind === "local") target.overlay.run(action);
  else relay(target.frameId, action);
}

// keydown を奪ったキーは、keyup で動くサイトのショートカットにも渡さない
function onKeyUp(e: KeyboardEvent): void {
  if (!consumedKeyCodes.delete(e.code)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

// --- カーソルとフォーカス ---

// 板の上で起きたマウス・ポインタ系のイベントは、ページのどのリスナーにも渡さない。
// content script は document_start で入るので、window の capture に付けたこのリスナーがページのものより先に動く
const INPUT_EVENT_TYPES = [
  "pointerdown",
  "pointerup",
  "pointermove",
  "pointerover",
  "pointerout",
  "pointerenter",
  "pointerleave",
  "pointercancel",
  "gotpointercapture",
  "lostpointercapture",
  "mousedown",
  "mouseup",
  "mousemove",
  "mouseover",
  "mouseout",
  "mouseenter",
  "mouseleave",
  "click",
  "auxclick",
  "dblclick",
  "contextmenu",
  "wheel",
  "touchstart",
  "touchmove",
  "touchend",
  "touchcancel",
  "dragstart",
  "selectstart",
];

function onInputEvent(e: Event): void {
  if (!enabled || suspended) return;
  if (performance.now() < holdInputUntil) {
    e.stopImmediatePropagation();
    return;
  }
  if (e.type === "pointermove" || e.type === "pointerdown") {
    const p = e as PointerEvent;
    for (const o of overlays.values()) o.handlePointer(p.clientX, p.clientY);
  }
  if (e.type === "mouseout" && (e as MouseEvent).relatedTarget === null) leaveWindow();

  for (const o of overlays.values()) {
    if (!o.isHost(e.target)) continue;
    e.stopImmediatePropagation();
    o.route(e);
    return;
  }
}

function leaveWindow(): void {
  for (const o of overlays.values()) o.leftWindow();
}

function onBlur(): void {
  // 子フレームにフォーカスが移っただけなら、ウィンドウから離れたことにはしない
  setTimeout(() => {
    if (document.activeElement instanceof HTMLIFrameElement) return;
    leaveWindow();
  }, 0);
}

// --- 覆いの停止 ---

function applySuspended(next: boolean): void {
  if (suspended === next) return;
  suspended = next;
  for (const o of overlays.values()) o.setSuspended(next);
}

// 自分のフレームはすぐ切り替え、ほかのフレームには background 経由で伝える
function requestSuspend(next: boolean): void {
  applySuspended(next);
  chrome.runtime.sendMessage<Message>({ type: "uvc:suspend", suspended: next }).catch(() => undefined);
}

// --- フレーム間のやりとり ---

let lastStatusKey = "";
let lastStatusAt = 0;

function currentStatus(): FrameStatus {
  const best = bestLocal();
  return {
    hasVideo: best !== null,
    lastInteractionAt: best?.lastInteractionAt ?? 0,
    area: area(best?.visibleRect ?? null),
  };
}

function reportFrameStatus(force = false): void {
  if (isTop) return;
  const status = currentStatus();
  const key = `${status.hasVideo}|${status.lastInteractionAt}|${Math.round(status.area / 1000)}`;
  if (key === lastStatusKey) return;
  const now = Date.now();
  const hasVideoChanged = !lastStatusKey.startsWith(`${status.hasVideo}|`);
  if (!force && !hasVideoChanged && now - lastStatusAt < STATUS_THROTTLE_MS) return;
  lastStatusKey = key;
  lastStatusAt = now;
  chrome.runtime.sendMessage<Message>({ type: "uvc:frame-status", status }).catch(() => undefined);
}

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse: (r: RunResponse) => void) => {
  if (msg.type === "uvc:frame-status-forward" && isTop) {
    if (msg.status.hasVideo) remoteFrames.set(msg.frameId, msg.status);
    else remoteFrames.delete(msg.frameId);
    return;
  }
  if (msg.type === "uvc:suspend-apply") {
    applySuspended(msg.suspended);
    return;
  }
  if (msg.type === "uvc:run") {
    const target = enabled ? bestLocal() : null;
    target?.run(msg.action);
    sendResponse({ ok: target !== null });
  }
});

// --- 設定 ---

function applyEnabled(): void {
  const next = enabledHere();
  if (next === enabled) return;
  enabled = next;
  if (enabled) scan();
  else teardown();
}

onSettingsChanged((next) => {
  settings = next;
  applyEnabled();
  for (const o of overlays.values()) o.settingsChanged();
});

// --- 起動 ---

window.addEventListener("keydown", onKeyDown, true);
window.addEventListener("keyup", onKeyUp, true);
for (const type of INPUT_EVENT_TYPES) {
  window.addEventListener(type, onInputEvent, { capture: true, passive: true });
}
window.addEventListener("blur", onBlur);
document.addEventListener("fullscreenchange", () => {
  for (const o of overlays.values()) o.fullscreenChanged();
  if (overlays.size > 0) holdInputEvents(FULLSCREEN_SETTLE_MS);
});
window.addEventListener("pagehide", () => {
  if (isTop) return;
  chrome.runtime
    .sendMessage<Message>({ type: "uvc:frame-status", status: { hasVideo: false, lastInteractionAt: 0, area: 0 } })
    .catch(() => undefined);
  lastStatusKey = "";
});
window.addEventListener("pageshow", () => reportFrameStatus(true));

new MutationObserver(scheduleScan).observe(document, { childList: true, subtree: true });
setInterval(scan, SCAN_INTERVAL_MS);
scan();

void loadSettings().then((loaded) => {
  settings = loaded;
  applyEnabled();
  for (const o of overlays.values()) o.settingsChanged();
});
