import type { Rect } from "../geometry";
import type { TargetDescriptor } from "../keymap";
import type { TimeRange } from "../media-math";

export const HOST_TAG = "uvc-overlay";

export function composedParent(node: Node): Element | null {
  if (node.parentElement) return node.parentElement;
  const root = node.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

export function composedContains(ancestor: Node, node: Node): boolean {
  for (let n: Node | null = node; n; n = composedParent(n)) {
    if (n === ancestor) return true;
  }
  return false;
}

// video の親から外へ向かって、body の手前まで
export function composedAncestors(el: Element): Element[] {
  const out: Element[] = [];
  for (let n = composedParent(el); n; n = composedParent(n)) {
    if (n === document.body || n === document.documentElement) break;
    out.push(n);
  }
  return out;
}

export function shadowRootOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  // closed な shadow root を付けるのはほぼカスタム要素なので、chrome.dom への問い合わせはそこに絞る
  if (el instanceof HTMLElement && el.localName.includes("-") && el.localName !== HOST_TAG) {
    try {
      return chrome.dom?.openOrClosedShadowRoot(el) ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

// document.fullscreenElement は shadow DOM の外側の要素を返すので、内側まで下りて実際に全画面になっている要素を探す
export function realFullscreenElement(): Element | null {
  let el = document.fullscreenElement;
  while (el) {
    const inner = shadowRootOf(el)?.fullscreenElement;
    if (!inner || inner === el) break;
    el = inner;
  }
  return el;
}

export function collectVideos(root: Document | ShadowRoot, out: Set<HTMLVideoElement>): void {
  root.querySelectorAll("video").forEach((v) => out.add(v));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const sr = shadowRootOf(n as Element);
    if (sr) collectVideos(sr, out);
  }
}

export function toRect(r: DOMRect): Rect {
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function viewportRect(): Rect {
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

export function timeRanges(tr: TimeRanges): TimeRange[] {
  const out: TimeRange[] = [];
  for (let i = 0; i < tr.length; i++) out.push({ start: tr.start(i), end: tr.end(i) });
  return out;
}

export function keyTargetDescriptor(e: Event): TargetDescriptor | null {
  const t = e.composedPath()[0];
  if (!(t instanceof Element)) return null;
  return {
    tagName: t.tagName,
    type: t instanceof HTMLInputElement ? t.type : null,
    isContentEditable: t instanceof HTMLElement && t.isContentEditable,
  };
}

export function nextFrames(n: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(n);
  });
}

// ページの CSS が全称セレクタなどで当たっても崩れないよう、外側の要素だけはインラインの !important で固める
export function setImportantStyles(el: HTMLElement, styles: Record<string, string>): void {
  for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v, "important");
}
