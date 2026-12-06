import { normalizeSettings, type Settings } from "./settings";

const KEY_SETTINGS = "settings";

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.sync.get(KEY_SETTINGS);
  return normalizeSettings(r[KEY_SETTINGS]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ [KEY_SETTINGS]: normalizeSettings(settings) });
}

export function onSettingsChanged(cb: (settings: Settings, previous: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    const c = changes[KEY_SETTINGS];
    if (area !== "sync" || !c) return;
    cb(normalizeSettings(c.newValue), normalizeSettings(c.oldValue));
  });
}
