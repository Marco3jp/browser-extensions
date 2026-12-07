import {
  MIN_VIDEO_HEIGHT,
  MIN_VIDEO_WIDTH,
  containsPoint,
  fullscreenTargetIndex,
  intersect,
  playerRootIndex,
  type Rect,
} from "../geometry";
import type { Action } from "../keymap";
import {
  FALLBACK_FRAME_DURATION,
  FrameDurationEstimator,
  bufferedEndAround,
  clamp,
  formatRate,
  formatTime,
  frameStep,
  seekableRange,
  snapToFrameStart,
  stepRate,
  stepVolume,
  type TimeRange,
} from "../media-math";
import type { Settings } from "../settings";
import { ControllerVisibility } from "../visibility";
import { PeakHold, formatDb, meterFraction } from "../audio-level";
import { formatDebugText, type DebugSection } from "../debug-info";
import { DebugCollector } from "./debug-collector";
import { LevelMeter } from "./level-meter";
import {
  HOST_TAG,
  composedAncestors,
  composedContains,
  nextFrames,
  realFullscreenElement,
  setImportantStyles,
  shadowRootOf,
  timeRanges,
  toRect,
  viewportRect,
} from "./dom";
import { ICONS, RATE_CHOICES, STYLE, TEMPLATE } from "./ui";

export interface OverlayContext {
  settings(): Settings;
  passClick(): boolean;
  // 全画面の切り替え中に、ページへマウス・ポインタ系のイベントを渡さないようにする
  holdInputEvents(ms: number): void;
}

const COMPACT_WIDTH = 420;
const FULLSCREEN_REQUEST_HOLD_MS = 1000;
const ROUTED_TYPES = new Set(["click", "pointerdown", "pointermove", "pointerup", "pointercancel"]);

function cloneMouseEvent(e: MouseEvent): MouseEvent {
  const init: PointerEventInit = {
    bubbles: e.bubbles,
    cancelable: e.cancelable,
    composed: false,
    clientX: e.clientX,
    clientY: e.clientY,
    screenX: e.screenX,
    screenY: e.screenY,
    button: e.button,
    buttons: e.buttons,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
    detail: e.detail,
  };
  if (e instanceof PointerEvent) {
    return new PointerEvent(e.type, {
      ...init,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      isPrimary: e.isPrimary,
    });
  }
  return new MouseEvent(e.type, init);
}
const DRAG_SEEK_INTERVAL_MS = 150;
const OSD_MS = 900;
const DEBUG_INTERVAL_MS = 500;
// これ以上なら 0 dB に達したとみなして赤字にする
const CLIP_DB = -0.1;

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

function signed(n: number, unit: string): string {
  return `${n > 0 ? "+" : "−"}${Math.abs(n)}${unit}`;
}

// video 1つにつき1枚。ページの DOM には外側の要素を1つ足すだけで、video にはプロパティの読み書き以外しない
export class VideoOverlay {
  hovered = false;
  eligible = false;
  lastInteractionAt = 0;
  visibleRect: Rect | null = null;

  private readonly host: HTMLElement;
  private readonly root: ShadowRoot;
  private readonly wrap: HTMLElement;
  private readonly surface: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly seek: HTMLElement;
  private readonly buffered: HTMLElement;
  private readonly played: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly playBtn: HTMLElement;
  private readonly muteBtn: HTMLElement;
  private readonly vol: HTMLElement;
  private readonly volFill: HTMLElement;
  private readonly time: HTMLElement;
  private readonly rateBtn: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly ccBtn: HTMLElement;
  private readonly fsBtn: HTMLElement;
  private readonly osdEl: HTMLElement;
  private readonly meterBars: HTMLElement[];
  private readonly meterDb: HTMLElement;
  private readonly debugBody: HTMLElement;

  private readonly visibility: ControllerVisibility;
  private readonly estimator = new FrameDurationEstimator();
  private readonly abort = new AbortController();
  private lastPresented: number | null = null;
  private pendingFrameStart: number | null = null;
  private rvfcHandle: number | null = null;
  private showing = false;
  private blocked = false;
  private geometryKey = "";
  private dragging: "seek" | "volume" | null = null;
  private captured: { el: Element; pointerId: number } | null = null;
  private stretched: { style: string | null } | null = null;
  private pointerTarget: Element | null = null;
  private dragTime: number | null = null;
  private lastDragSeekAt = 0;
  private osdTimer: ReturnType<typeof setTimeout> | null = null;
  private renderQueued = false;
  private disposed = false;
  private suspended = false;

  private readonly meter = new LevelMeter();
  private readonly peakHolds = [new PeakHold(), new PeakHold()];
  private meterOn = false;
  private meterError: string | null = null;
  private meterRaf = 0;
  private heldPeakDb = -Infinity;

  private readonly collector: DebugCollector;
  private debugTimer: ReturnType<typeof setInterval> | null = null;
  private debugText = "";

  constructor(
    readonly video: HTMLVideoElement,
    private readonly ctx: OverlayContext,
  ) {
    this.host = document.createElement(HOST_TAG);
    this.host.setAttribute("popover", "manual");
    setImportantStyles(this.host, {
      position: "fixed",
      inset: "auto",
      margin: "0",
      padding: "0",
      border: "0 none",
      outline: "none",
      background: "transparent",
      overflow: "visible",
      "box-sizing": "border-box",
      "min-width": "0",
      "min-height": "0",
      "max-width": "none",
      "max-height": "none",
      transform: "none",
      opacity: "1",
      visibility: "visible",
      filter: "none",
      "clip-path": "none",
      "color-scheme": "normal",
      "pointer-events": "none",
    });

    const root = this.host.attachShadow({ mode: "closed" });
    this.root = root;
    root.innerHTML = `<style>${STYLE}</style>${TEMPLATE}`;
    this.wrap = q(root, ".wrap");
    this.surface = q(root, ".surface");
    this.bar = q(root, ".bar");
    this.seek = q(root, ".seek");
    this.buffered = q(root, ".buffered");
    this.played = q(root, ".played");
    this.handle = q(root, ".handle");
    this.tip = q(root, ".tip");
    this.playBtn = q(root, ".play");
    this.muteBtn = q(root, ".mute");
    this.vol = q(root, ".vol");
    this.volFill = q(root, ".vol-fill");
    this.time = q(root, ".time");
    this.rateBtn = q(root, ".rate");
    this.menu = q(root, ".menu");
    this.ccBtn = q(root, ".cc");
    this.fsBtn = q(root, ".fs");
    this.osdEl = q(root, ".osd");
    this.meterBars = Array.from(root.querySelectorAll<HTMLElement>(".meter .ch"));
    this.meterDb = q(root, ".meter-db");
    this.debugBody = q(root, ".debug-body");
    this.collector = new DebugCollector(video);

    this.visibility = new ControllerVisibility({
      delays: () => this.ctx.settings().hideDelays,
      keepVisibleWhilePaused: () => this.ctx.settings().keepVisibleWhilePaused,
      onChange: (visible) => {
        this.wrap.classList.toggle("hidden", !visible);
        if (!visible) this.menu.classList.remove("open");
        else this.scheduleRender();
        this.updateMeterLoop();
      },
    });
    this.visibility.setPaused(video.paused);

    this.buildRateMenu();
    this.bindUi();
    this.bindVideo();
    this.startFrameTracking();
    this.render();
  }

  // 毎フレーム呼ばれる。video の位置と、重ねてよい状態かを見直す
  sync(): void {
    if (this.disposed) return;
    const v = this.video;
    const rect = toRect(v.getBoundingClientRect());
    const visible = intersect(rect, viewportRect());
    const fsEl = realFullscreenElement();
    const eligible =
      v.isConnected &&
      visible !== null &&
      rect.width >= MIN_VIDEO_WIDTH &&
      rect.height >= MIN_VIDEO_HEIGHT &&
      v.readyState >= HTMLMediaElement.HAVE_METADATA &&
      // 背景に流すだけの動画（ループ＋ミュート）の上には重ねない。上に載ったリンクやボタンを塞いでしまう
      !(v.loop && v.muted) &&
      // video そのものが全画面のときは、板を全画面の中に置けず操作も受けられないので出さない
      (!fsEl || (fsEl !== v && composedContains(fsEl, v))) &&
      v.checkVisibility({ visibilityProperty: true, opacityProperty: true });

    this.eligible = eligible;
    this.visibleRect = eligible ? visible : null;
    if (!eligible || !visible) {
      this.setHovered(false);
      this.setShowing(false);
      return;
    }

    this.setShowing(true);
    const key = `${visible.left}|${visible.top}|${visible.width}|${visible.height}`;
    if (key !== this.geometryKey) {
      this.geometryKey = key;
      setImportantStyles(this.host, {
        left: `${visible.left}px`,
        top: `${visible.top}px`,
        width: `${visible.width}px`,
        height: `${visible.height}px`,
      });
      this.wrap.classList.toggle("compact", visible.width < COMPACT_WIDTH);
    }
    this.wrap.classList.toggle("pass", this.ctx.passClick());
  }

  // ページ全体の pointermove から呼ばれる
  handlePointer(x: number, y: number): void {
    if (!this.eligible || !this.visibleRect || !containsPoint(this.visibleRect, x, y)) {
      this.setBlocked(false);
      this.setHovered(false);
      this.setPointerTarget(null);
      return;
    }
    this.setBlocked(!this.ownsPoint(x, y));
    if (this.blocked) {
      this.setHovered(false);
      return;
    }
    this.setHovered(true);
    this.lastInteractionAt = Date.now();
    this.visibility.pointerMovedOnVideo();
  }

  leftWindow(): void {
    this.setHovered(false);
    this.setPointerTarget(null);
    this.visibility.leftWindow();
  }

  isHost(target: EventTarget | null): boolean {
    return target === this.host;
  }

  // ページの window で止めたマウス・ポインタのイベントを、自前の UI にだけ届ける。
  // 複製は composed: false なので shadow root の外へは出ず、ページのリスナーには届かない。
  // play() や requestFullscreen() に要るユーザー操作の扱いは、元のイベントが届いた時点でブラウザが付けている
  route(e: Event): void {
    if (!(e instanceof MouseEvent)) return;
    const target = this.internalTarget(e);
    if (e.type === "pointermove" || e.type === "pointerdown") this.setPointerTarget(target);
    if (!target || !ROUTED_TYPES.has(e.type)) return;
    target.dispatchEvent(cloneMouseEvent(e));
  }

  // 全画面に入るときも出るときも、置き場所を選び直して top layer に出し直す
  fullscreenChanged(): void {
    if (!document.fullscreenElement) this.unstretch();
    this.setShowing(false);
    this.sync();
  }

  settingsChanged(): void {
    this.visibility.settingsChanged();
  }

  run(action: Action): void {
    this.lastInteractionAt = Date.now();
    this.meter.resume();
    switch (action.type) {
      case "seek":
        if (action.unit === "frames") this.stepFrames(action.amount);
        else this.seekBy(action.amount);
        break;
      case "volume":
        this.changeVolume(action.delta);
        break;
      case "toggleMute":
        this.toggleMute();
        break;
      case "rate":
        this.setRate(stepRate(this.video.playbackRate, action.delta));
        break;
      case "toggleFullscreen":
        void this.toggleFullscreen();
        break;
      case "toggleDebug":
        this.setDebug(!this.debugTimer);
        break;
      case "toggleMeter":
        this.setMeter(!this.meterOn);
        break;
      case "toggleSuspend":
        // タブ全体の切り替えなので main.ts が扱う
        break;
    }
    this.visibility.poke();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    if (this.rvfcHandle !== null) this.video.cancelVideoFrameCallback(this.rvfcHandle);
    if (this.osdTimer) clearTimeout(this.osdTimer);
    this.visibility.dispose();
    this.setDebug(false);
    this.setMeter(false);
    this.unstretch();
    this.host.remove();
  }

  // サイト本来のプレイヤーを操作したいときのために、板をクリックもカーソルも受けない状態にする。
  // 案内を出すため、板そのものは出したままにして中身だけ消す
  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.wrap.classList.toggle("suspended", suspended);
    if (suspended) {
      this.menu.classList.remove("open");
      this.setHovered(false);
      this.setPointerTarget(null);
      this.captured = null;
      this.dragging = null;
    }
    this.osd(suspended ? "コントローラを止めました（o で戻す）" : "コントローラを戻しました");
    this.updateMeterLoop();
  }

  // --- デバッグ情報 ---

  private setDebug(on: boolean): void {
    if (on === (this.debugTimer !== null)) return;
    this.wrap.classList.toggle("debug-on", on);
    if (on) {
      this.collector.reset();
      this.renderDebug();
      this.debugTimer = setInterval(() => this.renderDebug(), DEBUG_INTERVAL_MS);
    } else if (this.debugTimer) {
      clearInterval(this.debugTimer);
      this.debugTimer = null;
    }
    this.updateMeterLoop();
  }

  private renderDebug(): void {
    const sections = this.collector.collect({
      frameDuration: this.estimator.estimate(),
      playerRoot: this.playerRoot(),
      passClick: this.ctx.passClick(),
      meter: this.meterSummary(),
    });
    this.debugText = formatDebugText(sections);
    this.debugBody.replaceChildren(...sections.flatMap((s) => this.debugSectionNodes(s)));
  }

  private debugSectionNodes(section: DebugSection): Node[] {
    const title = document.createElement("div");
    title.className = "sec";
    title.textContent = section.title;
    const rows = section.rows.map(([k, v]) => {
      const row = document.createElement("div");
      const key = document.createElement("span");
      key.className = "k";
      key.textContent = `${k}: `;
      row.append(key, v);
      return row;
    });
    return [title, ...rows];
  }

  private copyDebug(): void {
    navigator.clipboard
      .writeText(this.debugText)
      .then(() => this.osd("デバッグ情報をコピーしました"))
      .catch(() => this.osd("コピーできませんでした"));
  }

  // --- 音量計 ---

  private setMeter(on: boolean): void {
    if (on === this.meterOn) return;
    if (on) {
      const error = this.meter.start(this.video);
      this.meterError = error;
      if (error) {
        this.osd(error);
        return;
      }
    } else {
      this.meter.stop();
      for (const h of this.peakHolds) h.reset();
      this.heldPeakDb = -Infinity;
    }
    this.meterOn = on;
    this.wrap.classList.toggle("meter-on", on);
    if (!this.disposed) this.osd(on ? "音量計を出しました" : "音量計を消しました");
    this.updateMeterLoop();
  }

  private meterSummary(): string {
    if (!this.meterOn) return this.meterError ?? "オフ（v で出す）";
    if (!this.meter.hasAudio) return "音声トラックがありません";
    return `直近の最大 ${formatDb(this.heldPeakDb)}（素材の音量。プレイヤーの音量設定をかける前）`;
  }

  // 見えていないときは測らない
  private updateMeterLoop(): void {
    const active =
      this.meterOn && !this.suspended && !this.disposed && (this.visibility.isVisible || this.debugTimer !== null);
    if (active && this.meterRaf === 0) {
      const tick = () => {
        this.drawMeter();
        this.meterRaf = requestAnimationFrame(tick);
      };
      this.meterRaf = requestAnimationFrame(tick);
    } else if (!active && this.meterRaf !== 0) {
      cancelAnimationFrame(this.meterRaf);
      this.meterRaf = 0;
    }
  }

  private drawMeter(): void {
    if (!this.meter.hasAudio) {
      this.meterDb.textContent = "音声なし";
      return;
    }
    const levels = this.meter.read();
    const now = performance.now();
    let held = -Infinity;
    levels.forEach((level, i) => {
      const hold = this.peakHolds[i].update(level.peakDb, now);
      held = Math.max(held, hold);
      const bar = this.meterBars[i];
      if (!bar) return;
      (bar.firstElementChild as HTMLElement).style.width = `${meterFraction(level.peakDb) * 100}%`;
      (bar.lastElementChild as HTMLElement).style.left = `${meterFraction(hold) * 100}%`;
    });
    this.heldPeakDb = held;
    this.meterDb.textContent = formatDb(held);
    this.meterDb.classList.toggle("clip", held >= CLIP_DB);
  }

  // --- 重ね方 ---

  private setShowing(show: boolean): void {
    if (show) {
      const parent = this.overlayParent();
      if (this.host.parentNode !== parent) {
        if (this.host.matches(":popover-open")) this.host.hidePopover();
        parent.append(this.host);
        this.showing = false;
        this.geometryKey = "";
      }
      if (this.showing && this.host.matches(":popover-open")) return;
      try {
        this.host.showPopover();
        this.showing = true;
      } catch {
        this.showing = false;
      }
      return;
    }
    if (!this.showing) return;
    this.showing = false;
    this.geometryKey = "";
    try {
      this.host.hidePopover();
    } catch {
      // すでに閉じている
    }
  }

  // 全画面中は、全画面になった要素の外側にあるものはクリックを受けられない（top layer に出していても同じ）。
  // そのため全画面のあいだだけ、全画面になった要素の中に板を置く
  private overlayParent(): ParentNode {
    const fsEl = realFullscreenElement();
    if (fsEl && fsEl !== this.video && composedContains(fsEl, this.video)) return shadowRootOf(fsEl) ?? fsEl;
    return document.documentElement;
  }

  private setBlocked(blocked: boolean): void {
    if (this.blocked === blocked) return;
    this.blocked = blocked;
    this.wrap.classList.toggle("blocked", blocked);
  }

  private setHovered(hovered: boolean): void {
    if (this.hovered === hovered) return;
    this.hovered = hovered;
    this.wrap.classList.toggle("hovered", hovered);
    if (!hovered) this.visibility.pointerLeftVideo();
  }

  // その座標で一番上にあるページの要素が、この動画のプレイヤーの一部かを見る。
  // モーダルや固定ヘッダーが動画に被さっているときは、そちらにクリックを通す
  private ownsPoint(x: number, y: number): boolean {
    const top = document.elementsFromPoint(x, y).find((el) => el.localName !== HOST_TAG);
    if (!top) return true;
    if (composedContains(top, this.video)) return true;
    const root = this.playerRoot();
    return root !== null && composedContains(root, top);
  }

  private playerRoot(): Element | null {
    const ancestors = composedAncestors(this.video);
    const rects = ancestors.map((a) => toRect(a.getBoundingClientRect()));
    const i = playerRootIndex(toRect(this.video.getBoundingClientRect()), rects);
    return i >= 0 ? ancestors[i] : null;
  }

  private fullscreenTarget(): Element {
    const ancestors = composedAncestors(this.video);
    const rects = ancestors.map((a) => toRect(a.getBoundingClientRect()));
    const i = fullscreenTargetIndex(toRect(this.video.getBoundingClientRect()), rects);
    // video 自体を全画面にすると板を中に置けないので、同じ大きさの外枠が無くても親要素を全画面にする
    return i >= 0 ? ancestors[i] : (ancestors[0] ?? document.body);
  }

  // 外枠を全画面にしてもサイトの CSS が追従しないとき、全画面のあいだだけ video を画面いっぱいに広げる
  private stretch(): void {
    if (this.stretched) return;
    this.stretched = { style: this.video.getAttribute("style") };
    setImportantStyles(this.video, {
      position: "fixed",
      inset: "0",
      width: "100%",
      height: "100%",
      "max-width": "none",
      "max-height": "none",
      margin: "0",
      transform: "none",
      "object-fit": "contain",
      background: "#000",
      "z-index": "2147483646",
    });
  }

  private unstretch(): void {
    if (!this.stretched) return;
    const { style } = this.stretched;
    this.stretched = null;
    if (style === null) this.video.removeAttribute("style");
    else this.video.setAttribute("style", style);
  }

  // --- 操作 ---

  private range(): TimeRange | null {
    return seekableRange(this.video.duration, timeRanges(this.video.seekable));
  }

  private togglePlay(): void {
    const v = this.video;
    if (v.paused || v.ended) {
      v.play().catch(() => this.osd("再生できませんでした"));
    } else {
      v.pause();
    }
  }

  private seekBy(seconds: number): void {
    const range = this.range();
    if (!range) {
      this.osd("この動画はシークできません");
      return;
    }
    this.pendingFrameStart = null;
    const t = clamp(this.video.currentTime + seconds, range.start, range.end);
    this.video.currentTime = t;
    this.osd(`${signed(seconds, "秒")}　${formatTime(t)}`);
  }

  private stepFrames(frames: number): void {
    const v = this.video;
    const range = this.range();
    if (!range) {
      this.osd("この動画はシークできません");
      return;
    }
    const estimated = this.estimator.estimate();
    const dur = estimated ?? FALLBACK_FRAME_DURATION;
    if (!v.paused) v.pause();
    const base = this.pendingFrameStart ?? this.lastPresented ?? snapToFrameStart(v.currentTime, dur);
    const { frameStart, seekTo } = frameStep(base, frames, dur);
    const target = clamp(seekTo, range.start, range.end);
    this.pendingFrameStart = frameStart;
    v.currentTime = target;
    const fps = estimated ? `${Math.round(1 / estimated)}fps` : "30fps と仮定";
    this.osd(`${signed(frames, "フレーム")}　${formatTime(target)}（${fps}）`);
  }

  private changeVolume(delta: number): void {
    const v = this.video;
    const next = stepVolume(v.volume, v.muted, delta);
    v.volume = next.volume;
    v.muted = next.muted;
    const pct = Math.round(next.volume * 100);
    this.osd(next.muted ? `ミュート中（音量 ${pct}%）` : `音量 ${pct}%`);
  }

  private toggleMute(): void {
    const v = this.video;
    v.muted = !v.muted;
    this.osd(v.muted ? "ミュート" : `ミュート解除（音量 ${Math.round(v.volume * 100)}%）`);
  }

  private setRate(rate: number): void {
    this.video.playbackRate = rate;
    this.osd(`速度 ${formatRate(rate)}`);
  }

  private async toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    this.ctx.holdInputEvents(FULLSCREEN_REQUEST_HOLD_MS);
    try {
      await this.fullscreenTarget().requestFullscreen();
    } catch {
      this.ctx.holdInputEvents(0);
      this.osd(window === window.top ? "全画面にできませんでした" : "全画面にできませんでした（埋め込み元が全画面を許可していない可能性があります）");
      return;
    }
    await nextFrames(2);
    if (!document.fullscreenElement) return;
    const r = this.video.getBoundingClientRect();
    if (r.width < window.innerWidth * 0.9 && r.height < window.innerHeight * 0.9) this.stretch();
  }

  private cycleSubtitles(): void {
    const tracks = this.subtitleTracks();
    if (tracks.length === 0) return;
    const current = tracks.findIndex((t) => t.mode === "showing");
    if (current >= 0) tracks[current].mode = "disabled";
    const next = current + 1 < tracks.length ? tracks[current + 1] : null;
    if (next) next.mode = "showing";
    this.osd(next ? `字幕: ${next.label || next.language || "字幕"}` : "字幕: オフ");
    this.scheduleRender();
  }

  private subtitleTracks(): TextTrack[] {
    return Array.from(this.video.textTracks).filter((t) => t.kind === "subtitles" || t.kind === "captions");
  }

  private osd(text: string): void {
    this.osdEl.textContent = text;
    this.osdEl.classList.add("show");
    if (this.osdTimer) clearTimeout(this.osdTimer);
    this.osdTimer = setTimeout(() => this.osdEl.classList.remove("show"), OSD_MS);
  }

  // --- イベント ---

  private bindUi(): void {
    const signal = this.abort.signal;
    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ) => el.addEventListener(type, fn, { signal });

    on(this.surface, "click", (e) => {
      if (e.button !== 0) return;
      if (this.menu.classList.contains("open")) {
        this.menu.classList.remove("open");
        return;
      }
      this.lastInteractionAt = Date.now();
      this.meter.resume();
      this.togglePlay();
    });

    on(q<HTMLElement>(this.root, ".debug .copy"), "click", () => this.copyDebug());
    on(q<HTMLElement>(this.root, ".debug .close"), "click", () => this.setDebug(false));

    on(this.playBtn, "click", () => this.togglePlay());
    on(this.muteBtn, "click", () => this.toggleMute());
    on(this.fsBtn, "click", () => void this.toggleFullscreen());
    on(this.ccBtn, "click", () => this.cycleSubtitles());
    on(this.rateBtn, "click", () => {
      this.menu.classList.toggle("open");
      this.renderRateMenu();
    });
    on(this.menu, "click", (e) => {
      const rate = Number((e.target as HTMLElement).dataset.rate);
      if (!Number.isFinite(rate)) return;
      this.setRate(rate);
      this.menu.classList.remove("open");
    });

    on(this.seek, "pointerdown", (e) => {
      if (e.button !== 0 || !this.range()) return;
      this.capture(this.seek, e.pointerId);
      this.dragging = "seek";
      this.seek.classList.add("dragging");
      this.pendingFrameStart = null;
      this.dragSeekTo(e.clientX, true);
    });
    on(this.seek, "pointermove", (e) => {
      this.showTip(e.clientX);
      if (this.dragging === "seek") this.dragSeekTo(e.clientX, false);
    });
    const endSeekDrag = (e: PointerEvent) => {
      if (this.dragging !== "seek") return;
      this.dragSeekTo(e.clientX, true);
      this.dragging = null;
      this.dragTime = null;
      this.captured = null;
      this.seek.classList.remove("dragging");
      this.updateOverControls();
    };
    on(this.seek, "pointerup", endSeekDrag);
    on(this.seek, "pointercancel", endSeekDrag);

    on(this.vol, "pointerdown", (e) => {
      if (e.button !== 0) return;
      this.capture(this.vol, e.pointerId);
      this.dragging = "volume";
      this.setVolumeAt(e.clientX);
    });
    on(this.vol, "pointermove", (e) => {
      if (this.dragging === "volume") this.setVolumeAt(e.clientX);
    });
    const endVolDrag = () => {
      if (this.dragging !== "volume") return;
      this.dragging = null;
      this.captured = null;
      this.updateOverControls();
    };
    on(this.vol, "pointerup", endVolDrag);
    on(this.vol, "pointercancel", endVolDrag);
  }

  private bindVideo(): void {
    const signal = this.abort.signal;
    const v = this.video;
    const render = () => this.scheduleRender();
    for (const type of ["timeupdate", "durationchange", "progress", "volumechange", "ratechange", "loadedmetadata", "emptied", "seeked"]) {
      v.addEventListener(type, render, { signal });
    }
    v.addEventListener("play", () => {
      this.visibility.setPaused(false);
      render();
    }, { signal });
    v.addEventListener("pause", () => {
      this.estimator.break();
      this.visibility.setPaused(true);
      render();
    }, { signal });
    v.addEventListener("seeking", () => {
      this.lastPresented = null;
      this.estimator.break();
      render();
    }, { signal });
    for (const type of ["addtrack", "removetrack", "change"]) {
      v.textTracks.addEventListener(type, render, { signal });
    }
    document.addEventListener("fullscreenchange", render, { signal });
  }

  // requestVideoFrameCallback は新しいフレームが表示されたときだけ呼ばれるので、止まっている間は何もしない
  private startFrameTracking(): void {
    const v = this.video;
    if (typeof v.requestVideoFrameCallback !== "function") return;
    const cb: VideoFrameRequestCallback = (_now, meta) => {
      if (this.disposed) return;
      if (!v.seeking) {
        this.lastPresented = meta.mediaTime;
        this.pendingFrameStart = null;
      }
      if (!v.paused && !v.seeking && v.playbackRate <= 1) this.estimator.push(meta.mediaTime);
      else this.estimator.break();
      this.rvfcHandle = v.requestVideoFrameCallback(cb);
    };
    this.rvfcHandle = v.requestVideoFrameCallback(cb);
  }

  private capture(el: Element, pointerId: number): void {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // ポインタがもう離れている
    }
    this.captured = { el, pointerId };
  }

  private internalTarget(e: MouseEvent): Element | null {
    if (this.captured && e instanceof PointerEvent && e.pointerId === this.captured.pointerId) {
      return this.captured.el;
    }
    const el = this.root.elementFromPoint(e.clientX, e.clientY);
    return el && this.wrap.contains(el) ? el : null;
  }

  // pointerenter / pointerleave は複製しても意味がないので、カーソルの下の要素から判断する
  private setPointerTarget(target: Element | null): void {
    if (this.pointerTarget === target) return;
    this.pointerTarget = target;
    this.updateOverControls();
    if (!target || !this.seek.contains(target)) this.seek.classList.remove("show-tip");
  }

  private updateOverControls(): void {
    const overBar = this.pointerTarget !== null && this.bar.contains(this.pointerTarget);
    this.visibility.setOverControls(overBar || this.dragging !== null);
  }

  // --- 描画 ---

  private ratioAt(el: HTMLElement, clientX: number): number {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? clamp((clientX - r.left) / r.width, 0, 1) : 0;
  }

  private dragSeekTo(clientX: number, commit: boolean): void {
    const range = this.range();
    if (!range) return;
    const t = range.start + this.ratioAt(this.seek, clientX) * (range.end - range.start);
    this.dragTime = t;
    const now = performance.now();
    if (commit || now - this.lastDragSeekAt >= DRAG_SEEK_INTERVAL_MS) {
      this.lastDragSeekAt = now;
      this.video.currentTime = t;
    }
    this.render();
  }

  private showTip(clientX: number): void {
    const range = this.range();
    if (!range) return;
    const ratio = this.ratioAt(this.seek, clientX);
    this.tip.textContent = formatTime(range.start + ratio * (range.end - range.start));
    this.tip.style.left = `${ratio * 100}%`;
    this.seek.classList.add("show-tip");
  }

  private setVolumeAt(clientX: number): void {
    const v = this.video;
    v.volume = Math.round(this.ratioAt(this.vol, clientX) * 100) / 100;
    if (v.volume > 0) v.muted = false;
  }

  private buildRateMenu(): void {
    this.menu.innerHTML = RATE_CHOICES.slice()
      .reverse()
      .map((r) => `<div data-rate="${r}">${formatRate(r)}</div>`)
      .join("");
  }

  private renderRateMenu(): void {
    for (const item of Array.from(this.menu.children) as HTMLElement[]) {
      item.classList.toggle("current", Number(item.dataset.rate) === this.video.playbackRate);
    }
  }

  private scheduleRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (!this.disposed) this.render();
    });
  }

  private render(): void {
    const v = this.video;
    this.playBtn.innerHTML = v.paused || v.ended ? ICONS.play : ICONS.pause;
    this.muteBtn.innerHTML = v.muted || v.volume === 0 ? ICONS.muted : ICONS.volume;
    this.volFill.style.width = `${(v.muted ? 0 : v.volume) * 100}%`;
    this.rateBtn.textContent = formatRate(v.playbackRate);
    this.fsBtn.innerHTML = document.fullscreenElement ? ICONS.exitFullscreen : ICONS.enterFullscreen;

    const range = this.range();
    this.seek.classList.toggle("disabled", !range);
    if (range) {
      const span = range.end - range.start;
      const current = this.dragTime ?? v.currentTime;
      const ratio = span > 0 ? clamp((current - range.start) / span, 0, 1) : 0;
      this.played.style.width = `${ratio * 100}%`;
      this.handle.style.left = `${ratio * 100}%`;
      const bufEnd = bufferedEndAround(v.currentTime, timeRanges(v.buffered));
      this.buffered.style.width = bufEnd === null || span <= 0 ? "0" : `${clamp((bufEnd - range.start) / span, 0, 1) * 100}%`;
      this.time.textContent = Number.isFinite(v.duration)
        ? `${formatTime(current)} / ${formatTime(v.duration)}`
        : `ライブ　−${formatTime(range.end - current)}`;
    } else {
      this.time.textContent = formatTime(v.currentTime);
    }

    const tracks = this.subtitleTracks();
    const active = tracks.find((t) => t.mode === "showing");
    this.ccBtn.classList.toggle("available", tracks.length > 0);
    this.ccBtn.classList.toggle("active", !!active);
    this.ccBtn.textContent = "字幕";
    this.ccBtn.title = active ? `字幕: ${active.label || active.language}` : "字幕: オフ";
  }
}
