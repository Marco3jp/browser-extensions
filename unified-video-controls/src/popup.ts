import { domainForHost, hostMatchesDomain, matchingDomains } from "./domains";
import type { Settings } from "./settings";
import { loadSettings, saveSettings } from "./storage";

type DomainListKey = "enabledDomains" | "passClickDomains";

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e as T;
}

function httpHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname : null;
  } catch {
    return null;
  }
}

// トップと違うホストの iframe のうち、video を持っているもの
async function videoFrameHosts(tabId: number, topHost: string): Promise<string[]> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => ({ url: location.href, videos: document.querySelectorAll("video").length }),
    });
    const hosts = results
      .filter((r) => r.frameId !== 0 && (r.result?.videos ?? 0) > 0)
      .map((r) => httpHost(r.result?.url))
      .filter((h): h is string => h !== null && h !== topHost);
    return [...new Set(hosts)];
  } catch {
    return [];
  }
}

// オンにするときは www. を外したドメインを足し、オフにするときはこのホストに当たるドメインをすべて外す
function toggled(list: string[], host: string, on: boolean): string[] {
  if (!on) return list.filter((d) => !hostMatchesDomain(host, d));
  const d = domainForHost(host);
  return d && !list.includes(d) ? [...list, d] : list;
}

let settings: Settings;

function checkbox(host: string, key: DomainListKey, box: HTMLInputElement, onChange?: () => void): void {
  box.checked = matchingDomains(host, settings[key]).length > 0;
  box.addEventListener("change", async () => {
    settings = { ...settings, [key]: toggled(settings[key], host, box.checked) };
    await saveSettings(settings);
    onChange?.();
  });
}

async function main(): Promise<void> {
  el("open-options").addEventListener("click", () => chrome.runtime.openOptionsPage());

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = httpHost(tab?.url);
  if (!tab?.id || !host) {
    el("controls").hidden = true;
    el("unsupported").hidden = false;
    return;
  }
  el("host").textContent = host;
  settings = await loadSettings();

  const showReload = () => {
    el("reload-note").hidden = false;
  };
  checkbox(host, "enabledDomains", el<HTMLInputElement>("enabled"), showReload);
  checkbox(host, "passClickDomains", el<HTMLInputElement>("pass-click"));

  const frameHosts = await videoFrameHosts(tab.id, host);
  if (frameHosts.length === 0) return;
  el("frames").hidden = false;
  for (const h of frameHosts) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    label.append(box, ` ${h} で使う`);
    el("frame-list").append(label);
    checkbox(h, "enabledDomains", box, showReload);
  }
}

void main();
