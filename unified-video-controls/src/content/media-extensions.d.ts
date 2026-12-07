// TypeScript の DOM 型に無いが Chrome にあるもの
interface HTMLMediaElement {
  captureStream(): MediaStream;
}

interface HTMLVideoElement {
  readonly webkitVideoDecodedByteCount?: number;
  readonly webkitAudioDecodedByteCount?: number;
}
