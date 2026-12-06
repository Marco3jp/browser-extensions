import {
  SOURCE_LABELS,
  bitrateKbps,
  classifySource,
  findStreamingResources,
  formatKbps,
  networkStateLabel,
  readyStateLabel,
  truncateMiddle,
  type DebugSection,
} from "../debug-info";
import { formatRate, formatTime } from "../media-math";
import { realFullscreenElement, timeRanges } from "./dom";

export interface OverlayDebugState {
  frameDuration: number | null;
  playerRoot: Element | null;
  passClick: boolean;
  meter: string;
}

export function describeElement(el: Element | null): string {
  if (!el) return "なし";
  const id = el.id ? `#${el.id}` : "";
  const cls = typeof el.className === "string" && el.className.trim()
    ? `.${el.className.trim().split(/\s+/).slice(0, 3).join(".")}`
    : "";
  return truncateMiddle(`${el.localName}${id}${cls}`, 80);
}

function yesNo(b: boolean): string {
  return b ? "はい" : "いいえ";
}

function ranges(tr: TimeRanges): string {
  const list = timeRanges(tr);
  if (list.length === 0) return "なし";
  return list.map((r) => `${formatTime(r.start)}–${formatTime(r.end)}`).join(", ");
}

// デバッグ情報のパネルを開いている間、0.5 秒ごとに呼ばれる。ビットレートは前回からの差で出す
export class DebugCollector {
  private last: { video: number; audio: number; mediaTime: number } | null = null;
  private videoKbps: number | null = null;
  private audioKbps: number | null = null;

  constructor(private readonly video: HTMLVideoElement) {}

  reset(): void {
    this.last = null;
    this.videoKbps = null;
    this.audioKbps = null;
  }

  collect(state: OverlayDebugState): DebugSection[] {
    const v = this.video;
    this.updateBitrate();

    const rect = v.getBoundingClientRect();
    const dpr = window.devicePixelRatio;
    const deviceW = Math.round(rect.width * dpr);
    const deviceH = Math.round(rect.height * dpr);
    const scale = v.videoWidth > 0 ? Math.min(deviceW / v.videoWidth, deviceH / v.videoHeight) : 0;

    const quality = v.getVideoPlaybackQuality();
    const dropRate = quality.totalVideoFrames > 0 ? (quality.droppedVideoFrames / quality.totalVideoFrames) * 100 : 0;

    const kind = classifySource(v.currentSrc, v.srcObject !== null);
    // 再生中の動画ファイルそのものは分割ファイルとして数えない
    const urls = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((u) => u !== v.currentSrc);
    const res = findStreamingResources(urls);

    const bufEnd = timeRanges(v.buffered).find((r) => r.start <= v.currentTime + 0.5 && v.currentTime <= r.end)?.end;
    const ahead = bufEnd !== undefined ? bufEnd - v.currentTime : 0;

    const tracks = Array.from(v.textTracks);
    const session = navigator.mediaSession;
    const meta = session?.metadata;

    return [
      {
        title: "映像",
        rows: [
          ["動画の解像度", v.videoWidth ? `${v.videoWidth} × ${v.videoHeight}` : "不明"],
          ["表示サイズ", `${Math.round(rect.width)} × ${Math.round(rect.height)} CSS px（画面の画素で ${deviceW} × ${deviceH}、devicePixelRatio ${dpr}）`],
          ["拡大率", scale > 0 ? `${scale.toFixed(2)} 倍` : "不明"],
          ["フレームレート（推定）", state.frameDuration ? `${(1 / state.frameDuration).toFixed(2)} fps` : "再生中に測ります"],
          ["映像のビットレート（推定）", v.webkitVideoDecodedByteCount === undefined ? "取得できません" : formatKbps(this.videoKbps)],
          ["音声のビットレート（推定）", v.webkitAudioDecodedByteCount === undefined ? "取得できません" : formatKbps(this.audioKbps)],
          ["描画したフレーム", `${quality.totalVideoFrames}（落ちた ${quality.droppedVideoFrames}、${dropRate.toFixed(1)}%／壊れた ${quality.corruptedVideoFrames}）`],
        ],
      },
      {
        title: "読み込み",
        rows: [
          ["読み込み方", SOURCE_LABELS[kind]],
          ["currentSrc", v.currentSrc ? truncateMiddle(v.currentSrc) : "なし"],
          ["マニフェスト（ページが読み込んだもの）", res.manifests.length ? res.manifests.map((m) => truncateMiddle(m)).join("\n  ") : "見つかりません"],
          ["分割ファイルの数", `${res.segmentCount}（ブラウザが記録している範囲のみ）`],
          ["最後の分割ファイル", res.lastSegment ? truncateMiddle(res.lastSegment) : "なし"],
          ["DRM（EME）", v.mediaKeys ? "使っている" : "使っていない"],
          ["crossorigin 属性", v.getAttribute("crossorigin") ?? "なし"],
          ["先読みしてある秒数", `${ahead.toFixed(1)} 秒`],
          ["buffered", ranges(v.buffered)],
          ["readyState", readyStateLabel(v.readyState)],
          ["networkState", networkStateLabel(v.networkState)],
          ["error", v.error ? `${v.error.code} ${v.error.message}` : "なし"],
        ],
      },
      {
        title: "再生",
        rows: [
          ["位置", `${formatTime(v.currentTime)}（${v.currentTime.toFixed(3)} 秒） / ${Number.isFinite(v.duration) ? formatTime(v.duration) : String(v.duration)}`],
          ["シークできる範囲", ranges(v.seekable)],
          ["状態", [v.paused ? "一時停止" : "再生中", v.ended ? "終了" : "", v.seeking ? "シーク中" : ""].filter(Boolean).join("・")],
          ["速度", `${formatRate(v.playbackRate)}（音程の維持 ${yesNo(v.preservesPitch)}）`],
          ["音量", `${Math.round(v.volume * 100)}%${v.muted ? "（ミュート中）" : ""}`],
          ["音量計", state.meter],
          ["字幕トラック", tracks.length ? tracks.map((t) => `${t.kind}:${t.label || t.language || "名前なし"}(${t.mode})`).join(", ") : "なし"],
          ["属性", ["autoplay", "loop", "muted", "controls", "playsinline", "preload"].filter((a) => v.hasAttribute(a)).map((a) => (a === "preload" ? `preload=${v.getAttribute(a)}` : a)).join(" ") || "なし"],
        ],
      },
      {
        title: "ページ",
        rows: [
          ["フレーム", window === window.top ? `トップ（${location.hostname}）` : `iframe（${location.hostname}）`],
          ["video 要素", describeElement(v)],
          ["プレイヤーとみなした外枠", describeElement(state.playerRoot)],
          ["全画面の要素", describeElement(realFullscreenElement())],
          ["ピクチャーインピクチャー", yesNo(document.pictureInPictureElement === v)],
          ["Media Session", meta ? truncateMiddle([meta.title, meta.artist, meta.album].filter(Boolean).join(" / ") || "タイトルなし", 100) : "設定なし"],
          ["Media Session の状態", session?.playbackState ?? "なし"],
          ["クリックを奪わない設定", yesNo(state.passClick)],
        ],
      },
    ];
  }

  private updateBitrate(): void {
    const v = this.video;
    const videoBytes = v.webkitVideoDecodedByteCount;
    const audioBytes = v.webkitAudioDecodedByteCount;
    if (videoBytes === undefined || audioBytes === undefined) return;
    const now = { video: videoBytes, audio: audioBytes, mediaTime: v.currentTime };
    const last = this.last;
    if (last && !v.seeking && now.mediaTime > last.mediaTime) {
      const dt = now.mediaTime - last.mediaTime;
      const vk = bitrateKbps(now.video - last.video, dt);
      const ak = bitrateKbps(now.audio - last.audio, dt);
      if (vk !== null) this.videoKbps = vk;
      if (ak !== null) this.audioKbps = ak;
      if (vk === null && ak === null) return;
    } else if (last && now.mediaTime === last.mediaTime) {
      return;
    }
    this.last = now;
  }
}
