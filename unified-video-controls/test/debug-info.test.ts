import { describe, expect, it } from "vitest";
import {
  bitrateKbps,
  classifySource,
  findStreamingResources,
  formatDebugText,
  formatKbps,
  readyStateLabel,
  truncateMiddle,
} from "../src/debug-info";

describe("classifySource", () => {
  it.each([
    ["", false, "none"],
    ["", true, "stream"],
    ["blob:https://example.com/abc", false, "blob"],
    ["https://cdn.example.com/master.m3u8?token=1", false, "hls"],
    ["https://cdn.example.com/movie.mp4", false, "file"],
  ] as const)("%s (srcObject: %s) → %s", (src, hasObj, expected) => {
    expect(classifySource(src, hasObj)).toBe(expected);
  });
});

describe("findStreamingResources", () => {
  it("マニフェストと分割ファイルを見分ける。クエリ付きでも拾う", () => {
    const r = findStreamingResources([
      "https://example.com/app.js",
      "https://cdn.example.com/master.m3u8?t=1",
      "https://cdn.example.com/720p/index.m3u8",
      "https://cdn.example.com/720p/seg1.ts",
      "https://cdn.example.com/720p/seg2.ts?t=2",
      "https://cdn.example.com/thumb.jpg",
    ]);
    expect(r.manifests).toEqual(["https://cdn.example.com/master.m3u8?t=1", "https://cdn.example.com/720p/index.m3u8"]);
    expect(r.segmentCount).toBe(2);
    expect(r.lastSegment).toBe("https://cdn.example.com/720p/seg2.ts?t=2");
  });

  it("同じマニフェストを何度も読み込んだら、最後に読んだ位置に並べる", () => {
    const r = findStreamingResources(["https://a/x.mpd", "https://a/y.mpd", "https://a/x.mpd"]);
    expect(r.manifests).toEqual(["https://a/y.mpd", "https://a/x.mpd"]);
  });

  it("ホスト名の .ts などに引っかからない", () => {
    expect(findStreamingResources(["https://video.ts/"]).segmentCount).toBe(0);
  });
});

describe("bitrateKbps", () => {
  it("再生位置 1 秒で 125000 バイトなら 1000 kbps", () => {
    expect(bitrateKbps(125_000, 1)).toBe(1000);
  });

  it("再生位置がほとんど進んでいないときやカウンタが戻ったときは null", () => {
    expect(bitrateKbps(1000, 0.1)).toBeNull();
    expect(bitrateKbps(-5, 1)).toBeNull();
  });
});

describe("formatKbps", () => {
  it("1000 kbps 以上は Mbps で出す", () => {
    expect(formatKbps(850.4)).toBe("850 kbps");
    expect(formatKbps(5234)).toBe("5.23 Mbps");
    expect(formatKbps(null)).toBe("測定中");
  });
});

describe("readyStateLabel", () => {
  it("数値と定数名を並べる", () => {
    expect(readyStateLabel(4)).toBe("4 HAVE_ENOUGH_DATA");
  });
});

describe("formatDebugText", () => {
  it("見出しごとに key: value を並べる", () => {
    expect(
      formatDebugText([
        { title: "A", rows: [["x", "1"]] },
        { title: "B", rows: [["y", "2"], ["z", "3"]] },
      ]),
    ).toBe("## A\nx: 1\n\n## B\ny: 2\nz: 3");
  });
});

describe("truncateMiddle", () => {
  it("長い URL は真ん中を省く", () => {
    const s = truncateMiddle("a".repeat(50) + "b".repeat(50), 21);
    expect(s).toBe("a".repeat(10) + "…" + "b".repeat(10));
  });
});
