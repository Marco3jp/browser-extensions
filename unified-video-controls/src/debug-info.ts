export type SourceKind = "none" | "stream" | "blob" | "hls" | "file";

export const SOURCE_LABELS: Record<SourceKind, string> = {
  none: "未設定",
  stream: "MediaStream（カメラや画面共有など）",
  blob: "blob: URL（多くは MediaSource。hls.js や dash.js などのプレイヤーが分割して読み込んでいる）",
  hls: "HLS をブラウザが直接再生",
  file: "動画ファイルを直接読み込み",
};

export function classifySource(currentSrc: string, hasSrcObject: boolean): SourceKind {
  if (hasSrcObject) return "stream";
  if (!currentSrc) return "none";
  if (currentSrc.startsWith("blob:")) return "blob";
  if (/\.m3u8(?:[?#]|$)/i.test(currentSrc)) return "hls";
  return "file";
}

const MANIFEST_RE = /\.(?:m3u8|mpd)(?:[?#]|$)/i;
const SEGMENT_RE = /\.(?:m4s|ts|m4v|m4a|mp4|aac|webm|cmfv|cmfa)(?:[?#]|$)/i;

export interface StreamingResources {
  manifests: string[];
  segmentCount: number;
  lastSegment: string | null;
}

// ページが読み込んだリソースの URL から、HLS / DASH のマニフェストと分割された動画のファイルを探す
export function findStreamingResources(urls: readonly string[], maxManifests = 3): StreamingResources {
  const manifests: string[] = [];
  let segmentCount = 0;
  let lastSegment: string | null = null;
  for (const url of urls) {
    const path = url.replace(/^[a-z]+:\/\/[^/]+/i, "");
    if (MANIFEST_RE.test(path)) {
      const i = manifests.indexOf(url);
      if (i >= 0) manifests.splice(i, 1);
      manifests.push(url);
    } else if (SEGMENT_RE.test(path)) {
      segmentCount++;
      lastSegment = url;
    }
  }
  return { manifests: manifests.slice(-maxManifests), segmentCount, lastSegment };
}

// 再生位置が進んだ秒数あたりのデコード量。倍速やシークに引きずられないよう、壁時計ではなく再生位置で割る
export function bitrateKbps(bytesDelta: number, mediaSecondsDelta: number): number | null {
  if (!(mediaSecondsDelta > 0.2) || bytesDelta < 0) return null;
  return (bytesDelta * 8) / 1000 / mediaSecondsDelta;
}

export function formatKbps(kbps: number | null): string {
  if (kbps === null) return "測定中";
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(2)} Mbps`;
  return `${Math.round(kbps)} kbps`;
}

const READY_STATES = ["HAVE_NOTHING", "HAVE_METADATA", "HAVE_CURRENT_DATA", "HAVE_FUTURE_DATA", "HAVE_ENOUGH_DATA"];
const NETWORK_STATES = ["NETWORK_EMPTY", "NETWORK_IDLE", "NETWORK_LOADING", "NETWORK_NO_SOURCE"];

export function readyStateLabel(n: number): string {
  return `${n} ${READY_STATES[n] ?? "?"}`;
}

export function networkStateLabel(n: number): string {
  return `${n} ${NETWORK_STATES[n] ?? "?"}`;
}

export interface DebugSection {
  title: string;
  rows: [string, string][];
}

export function formatDebugText(sections: readonly DebugSection[]): string {
  return sections
    .map((s) => [`## ${s.title}`, ...s.rows.map(([k, v]) => `${k}: ${v}`)].join("\n"))
    .join("\n\n");
}

export function truncateMiddle(s: string, max = 120): string {
  if (s.length <= max) return s;
  const half = Math.floor((max - 1) / 2);
  return `${s.slice(0, half)}…${s.slice(s.length - half)}`;
}
