import type { HideDelays } from "./settings";

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface VisibilityOptions {
  delays: () => HideDelays;
  keepVisibleWhilePaused: () => boolean;
  onChange: (visible: boolean) => void;
  timers?: Timers;
}

type PointerPlace = "video" | "page";

// コントローラを出す・隠すタイミングを決める。
// 「ウィンドウから離れた」は離れた瞬間の隠し方だけを決め、その後カーソルが動画の上で動けば普通に出す
export class ControllerVisibility {
  private visible = false;
  private pointer: PointerPlace = "page";
  private away = false;
  private paused = true;
  private overControls = false;
  private timer: unknown = null;
  private readonly timers: Timers;

  constructor(private readonly opts: VisibilityOptions) {
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    };
  }

  get isVisible(): boolean {
    return this.visible;
  }

  pointerMovedOnVideo(): void {
    this.pointer = "video";
    this.away = false;
    this.show();
  }

  pointerLeftVideo(): void {
    if (this.pointer !== "video") return;
    this.pointer = "page";
    this.reschedule();
  }

  leftWindow(): void {
    this.away = true;
    this.overControls = false;
    this.reschedule();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused && this.opts.keepVisibleWhilePaused()) this.show();
    else this.reschedule();
  }

  setOverControls(over: boolean): void {
    this.overControls = over;
    if (over) this.show();
    else this.reschedule();
  }

  // キー操作などで、今の状態に応じた時間だけ出す
  poke(): void {
    this.show();
  }

  hideNow(): void {
    this.clearTimer();
    this.setVisible(false);
  }

  settingsChanged(): void {
    this.reschedule();
  }

  dispose(): void {
    this.clearTimer();
  }

  currentDelay(): number | null {
    if (this.overControls) return null;
    if (this.paused && this.opts.keepVisibleWhilePaused()) return null;
    const d = this.opts.delays();
    if (this.away) return d.leftWindowMs;
    if (this.pointer === "page") return d.leftVideoMs;
    return d.idleOnVideoMs;
  }

  private show(): void {
    this.setVisible(true);
    this.reschedule();
  }

  private reschedule(): void {
    this.clearTimer();
    if (!this.visible) return;
    const delay = this.currentDelay();
    if (delay === null) return;
    if (delay <= 0) {
      this.setVisible(false);
      return;
    }
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      this.setVisible(false);
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private setVisible(v: boolean): void {
    if (this.visible === v) return;
    this.visible = v;
    this.opts.onChange(v);
  }
}
