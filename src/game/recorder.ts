import type { Audio } from './audio';

export const CLIP_MIN_SECONDS = 2;
export const CLIP_MAX_SECONDS = 60;
export const DEFAULT_CLIP_SECONDS = 10;
export const CLIP_FRAME_RATE = 30;
export const CLIP_VIDEO_BITRATE = 500000;
export const CLIP_MAX_WIDTH = 426;
export const CLIP_MAX_HEIGHT = 240;

export const clampClipSeconds = (value: number) => Number.isFinite(value)
  ? Math.max(CLIP_MIN_SECONDS, Math.min(CLIP_MAX_SECONDS, Math.round(value)))
  : DEFAULT_CLIP_SECONDS;

export interface ClipStatus {
  active: boolean;
  saving: boolean;
  remaining: number;
  duration: number;
  supported: boolean;
}

interface Session {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  timer: number;
  started: number;
  duration: number;
  mimeType: string;
  saving: boolean;
  cancelled: boolean;
  finalized: boolean;
  cleaned: boolean;
  manual: boolean;
  lastFrame: number;
  startedEvent: boolean;
}

/** Object URLs stay alive long enough for the browser to start the download. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function mimeType(withAudio: boolean) {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  const candidates = withAudio
    // VP8 keeps the low-bitrate encoder inexpensive; retain fallbacks for other browsers.
    ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4']
    : ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4'];
  return candidates.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) ?? '';
}

/**
 * Records the existing canvas stream; there is no second render loop or per-frame canvas copy.
 * Audio is added only while a recording is active and is disconnected again afterwards.
 */
export class ClipRecorder {
  private session: Session | null = null;
  private duration = DEFAULT_CLIP_SECONDS;
  onError?: (message: string) => void;
  onSaved?: (filename: string) => void;
  /** Restores the renderer after both successful and cancelled recordings. */
  onEnd?: () => void;

  constructor(private canvas: HTMLCanvasElement, private audio?: Audio) {}

  get supported() { return typeof MediaRecorder !== 'undefined' && typeof this.canvas.captureStream === 'function'; }

  get status(): ClipStatus {
    const s = this.session;
    if (!s) return { active: false, saving: false, remaining: 0, duration: this.duration, supported: this.supported };
    // A start event is queued by the browser; treat that short pending window as active too so a
    // second F4 cannot accidentally start (or roll back) a second recording.
    const active = !s.saving && !s.cancelled && !s.finalized && (s.recorder.state === 'recording' || !s.startedEvent);
    return {
      active,
      saving: s.saving && !s.cancelled,
      remaining: active ? Math.max(0, s.duration - (performance.now() - s.started) / 1000) : 0,
      duration: s.duration,
      supported: this.supported,
    };
  }

  setDuration(seconds: number) { this.duration = clampClipSeconds(seconds); }

  start(seconds = this.duration): boolean {
    if (this.session) { this.onError?.('A clip is already being saved'); return false; }
    if (!this.supported) { this.onError?.('Clip recording is not supported in this browser'); return false; }
    const duration = clampClipSeconds(seconds);
    let stream: MediaStream, manual = false;
    try {
      // Let the browser drive canvas capture at the encoder rate. This avoids a synchronous
      // requestFrame() handoff on every rendered frame, which can stall the game loop.
      stream = this.canvas.captureStream(CLIP_FRAME_RATE);
    } catch {
      // Some browsers only expose manual canvas capture. Retain that path as a fallback.
      try {
        stream = this.canvas.captureStream(0);
        const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
        manual = typeof track?.requestFrame === 'function';
        if (!manual) {
          for (const track of stream.getTracks()) track.stop();
          stream = this.canvas.captureStream(CLIP_FRAME_RATE);
        }
      } catch { this.onError?.('Could not capture the game canvas'); return false; }
    }
    const audio = this.audio?.captureAudio() ?? null;
    if (audio) for (const track of audio.getAudioTracks()) {
      try { stream.addTrack(track); } catch { track.stop(); }
    }
    if (!stream.getVideoTracks().length) {
      for (const track of stream.getTracks()) track.stop();
      this.audio?.stopAudioCapture();
      this.onError?.('Could not capture a video track');
      return false;
    }
    const type = mimeType(stream.getAudioTracks().length > 0);
    // The recording renderer is capped at roughly 240p. Keep the bitrate low without making the
    // image unusable: tracers, muzzle flashes and other gameplay details still need enough bits.
    const videoBitsPerSecond = CLIP_VIDEO_BITRATE;
    let recorder: MediaRecorder;
    try { recorder = type ? new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond }) : new MediaRecorder(stream, { videoBitsPerSecond }); }
    catch {
      try { recorder = new MediaRecorder(stream); }
      catch {
        for (const track of stream.getTracks()) track.stop();
        this.audio?.stopAudioCapture();
        this.onError?.('Video recording is unavailable in this browser');
        return false;
      }
    }
    const s: Session = { recorder, stream, chunks: [], timer: 0, started: performance.now(), duration, mimeType: type || recorder.mimeType || 'video/webm', saving: false, cancelled: false, finalized: false, cleaned: false, manual, lastFrame: 0, startedEvent: false };
    this.session = s;
    recorder.ondataavailable = e => { if (e.data.size) s.chunks.push(e.data); };
    recorder.onerror = () => {
      if (this.session !== s || s.finalized) return;
      this.onError?.('Clip recording failed');
      this.cancel();
    };
    recorder.onstart = () => {
      if (this.session !== s || s.finalized) return;
      s.startedEvent = true; s.started = performance.now();
      // A stalled main thread can delay this event. Do not let the wall-clock duration expire
      // before the encoder has actually started, and honor an early stop requested meanwhile.
      if (s.cancelled || s.saving) {
        if (s.recorder.state === 'recording') { try { s.recorder.stop(); } catch { this.finalize(s); } }
        return;
      }
      s.timer = window.setTimeout(() => this.stop(), duration * 1000);
    };
    recorder.onstop = () => this.finalize(s);
    try { recorder.start(1000); }
    catch {
      s.cancelled = true;
      this.cleanup(s);
      this.onError?.('Could not start video recording');
      return false;
    }
    this.audio?.resume();
    return true;
  }

  /** Manual fallback only; normal recording is driven by the browser's canvas capture track. */
  captureFrame(): void {
    const s = this.session;
    if (!s || !s.manual || s.saving || s.cancelled || s.finalized || s.recorder.state !== 'recording') return;
    const now = performance.now();
    if (now - s.lastFrame < 1000 / CLIP_FRAME_RATE) return;
    s.lastFrame = now;
    const track = s.stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    if (!track || typeof track.requestFrame !== 'function') return;
    try { track.requestFrame(); } catch { /* the track may have been stopped during cleanup */ }
  }

  /** Stop early and download the completed clip. */
  stop(): boolean {
    const s = this.session;
    if (!s || s.saving || s.cancelled || s.finalized) return false;
    s.saving = true; clearTimeout(s.timer);
    // If start is still queued, onstart will issue the stop after the encoder is ready.
    if (!s.startedEvent) return true;
    if (s.recorder.state === 'inactive') {
      // The stop event may already be queued. Finalize on the next task if it did not arrive.
      window.setTimeout(() => this.finalize(s), 0);
      return true;
    }
    try { s.recorder.stop(); return true; }
    catch { this.onError?.('Could not finish the clip'); this.cancel(); return false; }
  }

  /** Cancel without creating a download, for example when leaving a battle. */
  cancel(): void {
    const s = this.session;
    if (!s || s.finalized) return;
    s.cancelled = true; s.saving = true; clearTimeout(s.timer);
    if (s.recorder.state === 'inactive') this.finalize(s);
    else { try { s.recorder.stop(); } catch { this.finalize(s); } }
  }

  dispose() { this.cancel(); }

  private finalize(s: Session) {
    if (s.finalized || this.session !== s) return;
    s.finalized = true; clearTimeout(s.timer);
    if (s.cancelled) { this.cleanup(s); return; }
    const blobType = s.recorder.mimeType || s.mimeType;
    const blob = new Blob(s.chunks, { type: blobType });
    this.cleanup(s);
    if (!blob.size) { this.onError?.('The clip was empty; please try again'); return; }
    const extension = blobType.includes('mp4') ? 'mp4' : 'webm';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `zarechensk-clip-${stamp}.${extension}`;
    downloadBlob(blob, filename);
    this.onSaved?.(filename);
  }

  private cleanup(s: Session) {
    if (s.cleaned) return;
    s.cleaned = true; clearTimeout(s.timer);
    for (const track of s.stream.getTracks()) { try { track.stop(); } catch { /* already stopped */ } }
    this.audio?.stopAudioCapture();
    const current = this.session === s;
    if (current) this.session = null;
    if (current) this.onEnd?.();
  }
}
