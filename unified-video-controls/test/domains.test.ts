import { describe, expect, it } from "vitest";
import {
  domainForHost,
  hostMatchesDomain,
  normalizeDomain,
  normalizeDomainList,
  toMatchPatterns,
} from "../src/domains";

describe("normalizeDomain", () => {
  it.each([
    ["youtube.com", "youtube.com"],
    ["  YouTube.COM ", "youtube.com"],
    ["https://www.youtube.com/watch?v=abc", "www.youtube.com"],
    ["*.nicovideo.jp", "nicovideo.jp"],
    [".nicovideo.jp", "nicovideo.jp"],
    ["localhost:3000", "localhost"],
    ["example.com.", "example.com"],
    ["例え.jp", "xn--r8jz45g.jp"],
    ["192.168.0.1", "192.168.0.1"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each(["", "   ", "foo bar", "a..b", "*"])("%s は null", (input) => {
    expect(normalizeDomain(input)).toBeNull();
  });
});

describe("normalizeDomainList", () => {
  it("正規化し、重複と不正な値は除く", () => {
    expect(normalizeDomainList(["YouTube.com", "youtube.com", 3, "", "*.nicovideo.jp"])).toEqual([
      "youtube.com",
      "nicovideo.jp",
    ]);
  });
});

describe("toMatchPatterns", () => {
  it("ドメイン本体とサブドメインの2つのパターンを作る", () => {
    expect(toMatchPatterns(["youtube.com"])).toEqual(["*://youtube.com/*", "*://*.youtube.com/*"]);
  });

  it("IPv4 にはサブドメインのパターンを作らない", () => {
    expect(toMatchPatterns(["127.0.0.1"])).toEqual(["*://127.0.0.1/*"]);
  });
});

describe("hostMatchesDomain", () => {
  it.each([
    ["youtube.com", "youtube.com", true],
    ["www.youtube.com", "youtube.com", true],
    ["m.youtube.com.", "youtube.com", true],
    ["notyoutube.com", "youtube.com", false],
    ["youtube.com.evil.example", "youtube.com", false],
  ])("%s と %s → %s", (host, domain, expected) => {
    expect(hostMatchesDomain(host, domain)).toBe(expected);
  });
});

describe("domainForHost", () => {
  it("先頭の www. を外す", () => {
    expect(domainForHost("www.example.com")).toBe("example.com");
    expect(domainForHost("video.example.com")).toBe("video.example.com");
  });
});
