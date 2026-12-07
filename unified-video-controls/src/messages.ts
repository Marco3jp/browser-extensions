import type { Action } from "./keymap";

export interface FrameStatus {
  hasVideo: boolean;
  lastInteractionAt: number;
  area: number;
}

// 子フレーム → background → トップフレーム: 子フレームに操作できる動画があるかを知らせる
export interface FrameStatusMessage {
  type: "uvc:frame-status";
  status: FrameStatus;
}

export interface FrameStatusForwardMessage {
  type: "uvc:frame-status-forward";
  frameId: number;
  status: FrameStatus;
}

// トップフレーム → background → 子フレーム: トップで受けたキー操作を、動画のある子フレームで実行する
export interface RelayMessage {
  type: "uvc:relay";
  frameId: number;
  action: Action;
}

export interface RunMessage {
  type: "uvc:run";
  action: Action;
}

// どこかのフレームで o が押されたら、タブ内の全フレームで覆いを止める・戻す
export interface SuspendMessage {
  type: "uvc:suspend";
  suspended: boolean;
}

export interface SuspendApplyMessage {
  type: "uvc:suspend-apply";
  suspended: boolean;
}

export type Message =
  | FrameStatusMessage
  | FrameStatusForwardMessage
  | RelayMessage
  | RunMessage
  | SuspendMessage
  | SuspendApplyMessage;

export interface RunResponse {
  ok: boolean;
}
