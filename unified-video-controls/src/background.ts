import { toMatchPatterns } from "./domains";
import type { Message, RunResponse } from "./messages";
import { loadSettings, onSettingsChanged } from "./storage";

const SCRIPT_ID = "uvc-content";

// 使うサイトにだけ content script を入れる。manifest の content_scripts では対象を後から変えられないので、ここで登録する
async function syncContentScript(): Promise<void> {
  const settings = await loadSettings();
  const matches = toMatchPatterns(settings.enabledDomains);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length > 0) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (matches.length === 0) return;
  await chrome.scripting.registerContentScripts([
    {
      id: SCRIPT_ID,
      matches,
      js: ["content.js"],
      runAt: "document_start",
      allFrames: true,
    },
  ]);
}

let syncing: Promise<void> = Promise.resolve();

function queueSync(): void {
  syncing = syncing.then(syncContentScript).catch((e) => console.error("content script の登録に失敗しました", e));
}

chrome.runtime.onInstalled.addListener(queueSync);
chrome.runtime.onStartup.addListener(queueSync);

onSettingsChanged((next, prev) => {
  if (next.enabledDomains.join("\n") !== prev.enabledDomains.join("\n")) queueSync();
});

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse: (r: RunResponse) => void) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;

  if (msg.type === "uvc:frame-status") {
    if (sender.frameId === undefined || sender.frameId === 0) return;
    chrome.tabs
      .sendMessage<Message>(
        tabId,
        { type: "uvc:frame-status-forward", frameId: sender.frameId, status: msg.status },
        { frameId: 0 },
      )
      .catch(() => undefined);
    return;
  }

  if (msg.type === "uvc:suspend") {
    chrome.tabs
      .sendMessage<Message>(tabId, { type: "uvc:suspend-apply", suspended: msg.suspended })
      .catch(() => undefined);
    return;
  }

  if (msg.type === "uvc:relay") {
    chrome.tabs
      .sendMessage<Message, RunResponse>(tabId, { type: "uvc:run", action: msg.action }, { frameId: msg.frameId })
      .then((res) => sendResponse({ ok: res?.ok === true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});
