export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const MIN_VIDEO_WIDTH = 200;
export const MIN_VIDEO_HEIGHT = 112;

export function containsPoint(r: Rect, x: number, y: number): boolean {
  return x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height;
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

export function area(r: Rect | null): number {
  return r ? r.width * r.height : 0;
}

export function sameRect(a: Rect, b: Rect, tolerance = 2): boolean {
  return (
    Math.abs(a.left - b.left) <= tolerance &&
    Math.abs(a.top - b.top) <= tolerance &&
    Math.abs(a.width - b.width) <= tolerance &&
    Math.abs(a.height - b.height) <= tolerance
  );
}

function containsRect(outer: Rect, inner: Rect, tolerance = 2): boolean {
  return (
    outer.left <= inner.left + tolerance &&
    outer.top <= inner.top + tolerance &&
    outer.left + outer.width >= inner.left + inner.width - tolerance &&
    outer.top + outer.height >= inner.top + inner.height - tolerance
  );
}

// ancestorRects は video の親から順に外へ向かって並べたもの。
// video と同じ大きさの祖先が続く限り外へ進み、一番外側を返す。無ければ -1（video 自身）
export function fullscreenTargetIndex(video: Rect, ancestorRects: readonly Rect[]): number {
  let found = -1;
  for (let i = 0; i < ancestorRects.length; i++) {
    if (!sameRect(video, ancestorRects[i])) break;
    found = i;
  }
  return found;
}

// サイトのコントローラや字幕のレイヤーを含む「プレイヤー全体」とみなす祖先。
// video を含み、面積が video の maxAreaRatio 倍以下の祖先が続く限り外へ進む
export function playerRootIndex(video: Rect, ancestorRects: readonly Rect[], maxAreaRatio = 2): number {
  const limit = area(video) * maxAreaRatio;
  let found = -1;
  for (let i = 0; i < ancestorRects.length; i++) {
    const r = ancestorRects[i];
    if (!containsRect(r, video) || area(r) > limit) break;
    found = i;
  }
  return found;
}

export interface TargetCandidate {
  visibleRect: Rect | null;
  hovered: boolean;
  lastInteractionAt: number;
  playing: boolean;
}

// キー操作の対象。ホバー中 → 最後に触った → 再生中で一番大きく見えている → 一番大きく見えている の順
export function pickTargetIndex(candidates: readonly TargetCandidate[]): number {
  const visible = candidates
    .map((c, i) => ({ c, i, a: area(c.visibleRect) }))
    .filter((x) => x.a > 0);
  if (visible.length === 0) return -1;

  const hovered = visible.find((x) => x.c.hovered);
  if (hovered) return hovered.i;

  const touched = visible.filter((x) => x.c.lastInteractionAt > 0);
  if (touched.length > 0) {
    return touched.reduce((a, b) => (b.c.lastInteractionAt > a.c.lastInteractionAt ? b : a)).i;
  }

  const playing = visible.filter((x) => x.c.playing);
  const pool = playing.length > 0 ? playing : visible;
  return pool.reduce((a, b) => (b.a > a.a ? b : a)).i;
}
