const svg = (body: string, filled = false) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? "currentColor" : "none"}" stroke="${
    filled ? "none" : "currentColor"
  }" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  play: svg(`<path d="M8 5v14l11-7z"/>`, true),
  pause: svg(`<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>`, true),
  volume: svg(`<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>`),
  muted: svg(`<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>`),
  enterFullscreen: svg(`<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>`),
  exitFullscreen: svg(`<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>`),
};

export const RATE_CHOICES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];

export const TEMPLATE = `
<div class="wrap hidden">
  <div class="surface"></div>
  <div class="osd"></div>
  <div class="bar">
    <div class="seek">
      <div class="track"><div class="buffered"></div><div class="played"></div></div>
      <div class="handle"></div>
      <div class="tip"></div>
    </div>
    <div class="row">
      <div class="btn play" title="再生・一時停止"></div>
      <div class="btn mute" title="ミュート (m)"></div>
      <div class="vol"><div class="vol-track"><div class="vol-fill"></div></div></div>
      <div class="time"></div>
      <div class="spacer"></div>
      <div class="rate-wrap">
        <div class="btn rate" title="再生速度 (Shift+< / Shift+>)"></div>
        <div class="menu"></div>
      </div>
      <div class="btn cc" title="字幕"></div>
      <div class="btn fs" title="全画面 (f)"></div>
    </div>
  </div>
</div>
`;

export const STYLE = `
:host { all: initial; }
.wrap {
  position: absolute; inset: 0;
  font: 13px/1.3 system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
  color: #fff; user-select: none; -webkit-user-select: none;
}
.surface { position: absolute; inset: 0; pointer-events: auto; }
.wrap.pass .surface, .wrap.blocked .surface { pointer-events: none; }
.wrap.hidden.hovered .surface { cursor: none; }

.bar {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 28px 12px 6px;
  background: linear-gradient(to bottom, transparent, rgba(0, 0, 0, 0.72));
  transition: opacity 0.18s;
  pointer-events: auto;
}
.wrap.hidden .bar, .wrap.blocked .bar { opacity: 0; pointer-events: none; }

.seek { position: relative; height: 16px; display: flex; align-items: center; cursor: pointer; }
.seek.disabled { visibility: hidden; }
.track { position: relative; width: 100%; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.25); transition: height 0.1s; }
.seek:hover .track, .seek.dragging .track { height: 6px; }
.buffered, .played { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; }
.buffered { background: rgba(255, 255, 255, 0.4); }
.played { background: #fff; }
.handle {
  position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px;
  border-radius: 50%; background: #fff; transform: scale(0); transition: transform 0.1s;
}
.seek:hover .handle, .seek.dragging .handle { transform: scale(1); }
.tip {
  position: absolute; bottom: 18px; transform: translateX(-50%);
  padding: 2px 6px; border-radius: 3px; background: rgba(0, 0, 0, 0.8);
  white-space: nowrap; font-variant-numeric: tabular-nums; display: none;
}
.seek.show-tip .tip { display: block; }

.row { display: flex; align-items: center; gap: 2px; height: 32px; margin-top: 2px; }
.btn {
  display: flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-width: 32px; height: 32px; padding: 0 6px; border-radius: 4px; cursor: pointer; white-space: nowrap;
}
.btn:hover { background: rgba(255, 255, 255, 0.15); }
.btn svg { width: 22px; height: 22px; }
.vol { width: 72px; height: 16px; display: flex; align-items: center; margin: 0 8px 0 2px; cursor: pointer; }
.vol-track { position: relative; width: 100%; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.25); }
.vol-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: #fff; }
.time { margin-left: 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.spacer { flex: 1; }
.rate { font-variant-numeric: tabular-nums; }
.rate-wrap { position: relative; }
.menu {
  position: absolute; right: 0; bottom: 36px; min-width: 72px; padding: 4px 0;
  border-radius: 6px; background: rgba(20, 20, 20, 0.92); display: none;
}
.menu.open { display: block; }
.menu div { padding: 4px 14px; text-align: right; cursor: pointer; font-variant-numeric: tabular-nums; }
.menu div:hover { background: rgba(255, 255, 255, 0.15); }
.menu div.current { font-weight: 700; }
.cc { display: none; }
.cc.available { display: flex; }
.cc.active { box-shadow: inset 0 -2px 0 #fff; }
.wrap.compact .vol, .wrap.compact .cc { display: none; }

.osd {
  position: absolute; left: 50%; top: 12%; transform: translateX(-50%);
  padding: 6px 14px; border-radius: 6px; background: rgba(0, 0, 0, 0.72);
  font-size: 15px; white-space: nowrap; font-variant-numeric: tabular-nums;
  opacity: 0; transition: opacity 0.15s; pointer-events: none;
}
.osd.show { opacity: 1; }
`;
