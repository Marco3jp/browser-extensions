import { amplitudeToDb, peakAndRms } from "../audio-level";

export interface ChannelLevel {
  peakDb: number;
  rmsDb: number;
}

// video.captureStream() で音を複製して測る。複製なので video の再生・音量・出力先には触らない。
// 測れるのは、プレイヤーの音量設定をかける前の素材の大きさ
export class LevelMeter {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private nodes: AudioNode[] = [];
  private analysers: AnalyserNode[] = [];
  private buf: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private readonly onTracksChanged = () => this.rebuild();

  // 測れないときは理由を返す
  start(video: HTMLVideoElement): string | null {
    if (this.ctx) return null;
    let stream: MediaStream;
    try {
      stream = video.captureStream();
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "Error";
      if (name === "SecurityError") return "別オリジンの動画なので測れません";
      if (name === "NotSupportedError") return "この動画からは音を取り出せません（DRM 付きなど）";
      return `測れません（${name}）`;
    }
    this.stream = stream;
    this.ctx = new AudioContext();
    stream.addEventListener("addtrack", this.onTracksChanged);
    stream.addEventListener("removetrack", this.onTracksChanged);
    this.rebuild();
    this.resume();
    return null;
  }

  // AudioContext はユーザー操作の中でないと動き出さないので、キー操作やクリックのたびに呼ぶ
  resume(): void {
    if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  get running(): boolean {
    return this.ctx !== null;
  }

  get hasAudio(): boolean {
    return this.analysers.length > 0;
  }

  read(): ChannelLevel[] {
    return this.analysers.map((a) => {
      if (this.buf.length !== a.fftSize) this.buf = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(this.buf);
      const { peak, rms } = peakAndRms(this.buf);
      return { peakDb: amplitudeToDb(peak), rmsDb: amplitudeToDb(rms) };
    });
  }

  stop(): void {
    this.disconnect();
    if (this.stream) {
      this.stream.removeEventListener("addtrack", this.onTracksChanged);
      this.stream.removeEventListener("removetrack", this.onTracksChanged);
      for (const t of this.stream.getTracks()) t.stop();
    }
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private disconnect(): void {
    for (const n of this.nodes) n.disconnect();
    this.nodes = [];
    this.analysers = [];
  }

  // 動画の読み込み直しなどで複製のトラックが入れ替わるので、そのたびにつなぎ直す
  private rebuild(): void {
    const { ctx, stream } = this;
    if (!ctx || !stream) return;
    this.disconnect();
    // 映像の複製は使わないので止める。止めないとフレームを複製し続ける
    for (const t of stream.getVideoTracks()) t.stop();
    const audio = stream.getAudioTracks().filter((t) => t.readyState === "live");
    if (audio.length === 0) return;

    const source = ctx.createMediaStreamSource(new MediaStream([audio[0]]));
    // モノラルでも左右の両方に出るよう、2ch に揃えてから分ける
    const upmix = ctx.createGain();
    upmix.channelCount = 2;
    upmix.channelCountMode = "explicit";
    upmix.channelInterpretation = "speakers";
    const splitter = ctx.createChannelSplitter(2);
    source.connect(upmix);
    upmix.connect(splitter);
    this.nodes = [source, upmix, splitter];
    for (let ch = 0; ch < 2; ch++) {
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      splitter.connect(a, ch);
      this.analysers.push(a);
      this.nodes.push(a);
    }
  }
}
