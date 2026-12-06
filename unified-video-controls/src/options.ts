import { normalizeDomain } from "./domains";
import {
  DEFAULT_SETTINGS,
  SEEK_MODIFIERS,
  normalizeSettings,
  type SeekModifier,
  type SeekUnit,
  type Settings,
} from "./settings";
import { loadSettings, saveSettings } from "./storage";

const MODIFIER_LABELS: Record<SeekModifier, string> = {
  none: "修飾キーなし",
  ctrl: "Ctrl",
  shift: "Shift",
  alt: "Alt",
};

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e as T;
}

function buildSeekRows(): void {
  el("seek-rows").innerHTML = SEEK_MODIFIERS.map(
    (m) => `
    <tr>
      <th>${MODIFIER_LABELS[m]} + ←→</th>
      <td>
        <select id="seek-${m}-unit">
          <option value="seconds">秒</option>
          <option value="frames">フレーム</option>
          <option value="off">使わない</option>
        </select>
      </td>
      <td><input type="number" id="seek-${m}-value" min="0.1" step="any" /></td>
    </tr>`,
  ).join("");
  for (const m of SEEK_MODIFIERS) {
    el<HTMLSelectElement>(`seek-${m}-unit`).addEventListener("change", () => syncValueEnabled(m));
  }
}

function syncValueEnabled(m: SeekModifier): void {
  el<HTMLInputElement>(`seek-${m}-value`).disabled = el<HTMLSelectElement>(`seek-${m}-unit`).value === "off";
}

function seconds(ms: number): string {
  return String(Math.round(ms / 100) / 10);
}

function render(s: Settings): void {
  for (const m of SEEK_MODIFIERS) {
    el<HTMLSelectElement>(`seek-${m}-unit`).value = s.seek[m].unit;
    el<HTMLInputElement>(`seek-${m}-value`).value = String(s.seek[m].value);
    syncValueEnabled(m);
  }
  el<HTMLInputElement>("idle-on-video").value = seconds(s.hideDelays.idleOnVideoMs);
  el<HTMLInputElement>("left-video").value = seconds(s.hideDelays.leftVideoMs);
  el<HTMLInputElement>("left-window").value = seconds(s.hideDelays.leftWindowMs);
  el<HTMLInputElement>("keep-while-paused").checked = s.keepVisibleWhilePaused;
  el<HTMLTextAreaElement>("enabled-domains").value = s.enabledDomains.join("\n");
  el<HTMLTextAreaElement>("pass-click-domains").value = s.passClickDomains.join("\n");
}

function lines(id: string): string[] {
  return el<HTMLTextAreaElement>(id)
    .value.split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function readForm(): Settings {
  const ms = (id: string) => Number(el<HTMLInputElement>(id).value) * 1000;
  const seek = Object.fromEntries(
    SEEK_MODIFIERS.map((m) => [
      m,
      {
        unit: el<HTMLSelectElement>(`seek-${m}-unit`).value as SeekUnit,
        value: Number(el<HTMLInputElement>(`seek-${m}-value`).value),
      },
    ]),
  );
  return normalizeSettings({
    seek,
    hideDelays: {
      idleOnVideoMs: ms("idle-on-video"),
      leftVideoMs: ms("left-video"),
      leftWindowMs: ms("left-window"),
    },
    keepVisibleWhilePaused: el<HTMLInputElement>("keep-while-paused").checked,
    enabledDomains: lines("enabled-domains"),
    passClickDomains: lines("pass-click-domains"),
  });
}

function invalidDomains(id: string): string[] {
  return lines(id).filter((l) => normalizeDomain(l) === null);
}

function showStatus(text: string, error = false): void {
  const s = el("status");
  s.textContent = text;
  s.classList.toggle("error", error);
}

async function main(): Promise<void> {
  buildSeekRows();
  render(await loadSettings());

  el("save").addEventListener("click", async () => {
    const bad = [...invalidDomains("enabled-domains"), ...invalidDomains("pass-click-domains")];
    const s = readForm();
    await saveSettings(s);
    render(s);
    if (bad.length) showStatus(`保存しました。ドメインとして読めない行は除きました: ${bad.join(", ")}`, true);
    else showStatus("保存しました");
  });

  el("reset").addEventListener("click", () => {
    render(DEFAULT_SETTINGS);
    showStatus("既定値を入れました。保存すると反映されます");
  });
}

void main();
