/**
 * Record Studio capture engine.
 *
 * Chromium does the encoding (MediaRecorder) and Infinity's main process owns the file: every
 * timeslice is streamed to disk as it is produced, so a long recording never sits in memory and
 * "saved" always means a verified file. The codec is detected at runtime — MP4/H.264 when this
 * build supports it, VP9/VP8 WebM otherwise.
 */

export interface RecordingSettingsLike {
  fps: number;
  quality: 'low' | 'balanced' | 'high';
  resolution: 'source' | '1080p' | '720p' | '480p';
  lowEnd: boolean;
  desktopAudio: boolean;
  mic: boolean;
  micDeviceId: string;
  micVolume: number;
  desktopVolume: number;
  muted: boolean;
}

export interface SavedRecording {
  ok: true;
  id: string;
  file: string;
  name: string;
  size: number;
  durationMs: number;
  width: number | null;
  height: number | null;
}

export interface StartOptions {
  sourceId: string;
  sourceName?: string;
  scene?: string;
  settings: RecordingSettingsLike;
}

export interface AudioLevels {
  mic: number;
  desktop: number;
}

type Invoker = (channel: string, ...args: unknown[]) => Promise<any>;

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
];

/** First recording format this build can actually encode, or null when none is available. */
export function pickMimeType(recorder: typeof MediaRecorder | undefined = typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder): string | null {
  if (!recorder || typeof recorder.isTypeSupported !== 'function') return null;
  for (const mime of MIME_CANDIDATES) {
    try {
      if (recorder.isTypeSupported(mime)) return mime;
    } catch {
      /* an unknown codec string is simply skipped */
    }
  }
  return null;
}

export function bitrateFor(settings: RecordingSettingsLike): number {
  if (settings.lowEnd) return 1_600_000;
  if (settings.quality === 'low') return 2_500_000;
  if (settings.quality === 'high') return 10_000_000;
  return 5_000_000;
}

export function sizeLimitFor(settings: RecordingSettingsLike): { width?: number; height?: number; frameRate: number } {
  const fps = settings.lowEnd ? Math.min(settings.fps || 30, 30) : settings.fps || 30;
  if (settings.lowEnd) return { width: 1280, height: 720, frameRate: fps };
  switch (settings.resolution) {
    case '480p':
      return { width: 854, height: 480, frameRate: fps };
    case '720p':
      return { width: 1280, height: 720, frameRate: fps };
    case '1080p':
      return { width: 1920, height: 1080, frameRate: fps };
    default:
      return { frameRate: fps };
  }
}

/** Real signal level from a live analyser; zero when the channel has no audio at all. */
function levelOf(analyser: AnalyserNode | null): number {
  if (!analyser) return 0;
  const buffer = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const value = (buffer[i] - 128) / 128;
    sum += value * value;
  }
  const rms = Math.sqrt(sum / buffer.length);
  // A gentle curve so quiet speech still moves the meter, without pretending silence is audio.
  return Math.min(1, Math.max(0, rms * 3.2));
}

export class StudioRecorder {
  private invoke: Invoker;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private displayStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private desktopGain: GainNode | null = null;
  private micGain: GainNode | null = null;
  private desktopAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private writeChain: Promise<unknown> = Promise.resolve();
  private segments: number[] = [];
  private segmentStart: number | null = null;
  private writeError: Error | null = null;
  private stopped = false;

  id = '';
  file = '';
  name = '';
  mime = '';
  desktopAudioActive = false;
  micActive = false;
  micError = '';
  width = 0;
  height = 0;
  /** Encoded bytes handed to the writer so far — the same bytes that are on disk. */
  bytesWritten = 0;

  constructor(invoke: Invoker) {
    this.invoke = invoke;
  }

  get active(): boolean {
    return !!this.recorder && !this.stopped;
  }

  get paused(): boolean {
    return this.recorder?.state === 'paused';
  }

  get previewStream(): MediaStream | null {
    return this.stream;
  }

  elapsedMs(): number {
    const completed = this.segments.reduce((sum, value) => sum + value, 0);
    return completed + (this.segmentStart ? Date.now() - this.segmentStart : 0);
  }

  levels(): AudioLevels {
    return { desktop: levelOf(this.desktopAnalyser), mic: levelOf(this.micAnalyser) };
  }

  async start(options: StartOptions): Promise<void> {
    if (this.recorder) throw new Error('A recording is already running.');
    if (!options.sourceId) throw new Error('Choose a capture source first.');

    const mime = pickMimeType();
    if (!mime) {
      throw new Error('This build cannot encode video — no supported recording codec was found.');
    }

    const settings = options.settings;
    const limit = sizeLimitFor(settings);
    const wantDesktopAudio = settings.desktopAudio && !settings.muted;

    // 1. Let the main process know which source this getDisplayMedia() is allowed to use.
    const permission = await this.invoke('recording:begin', {
      sourceId: options.sourceId,
      mime,
      scene: options.scene || 'Recording',
      sourceName: options.sourceName || '',
      audio: wantDesktopAudio
    });
    if (!permission?.ok) throw new Error(permission?.error || 'The recording could not be started.');
    this.id = permission.id;
    this.file = permission.file;
    this.name = permission.name;
    this.mime = mime;

    try {
      // 2. Capture the chosen display or window. This is the real Chromium capture path.
      this.displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: limit.frameRate, max: limit.frameRate },
          ...(limit.width && limit.height ? { width: { max: limit.width }, height: { max: limit.height } } : {})
        },
        audio: wantDesktopAudio
      });

      const videoTrack = this.displayStream.getVideoTracks()[0];
      if (!videoTrack) {
        throw new Error('The capture source produced no video track. Pick another display or window.');
      }
      const trackSettings = videoTrack.getSettings();
      this.width = Number(trackSettings.width) || 0;
      this.height = Number(trackSettings.height) || 0;
      this.desktopAudioActive = this.displayStream.getAudioTracks().length > 0;

      // 3. Optional microphone, mixed with the desktop audio through one AudioContext.
      const audioTracks: MediaStreamTrack[] = [...this.displayStream.getAudioTracks()];
      if (settings.mic) {
        try {
          this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              ...(settings.micDeviceId ? { deviceId: { exact: settings.micDeviceId } } : {}),
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: true
            }
          });
          this.micActive = this.micStream.getAudioTracks().length > 0;
        } catch (err) {
          // A missing or busy microphone must not lose the video: record it and say so.
          this.micActive = false;
          this.micError = `Microphone unavailable (${(err as Error).message}). Recording continues without it.`;
        }
      }

      if (audioTracks.length || this.micStream) {
        this.context = new AudioContext();
        if (this.context.state === 'suspended') await this.context.resume().catch(() => {});
        this.destination = this.context.createMediaStreamDestination();
        this.desktopGain = this.context.createGain();
        this.micGain = this.context.createGain();
        this.applyVolumes(settings);

        if (audioTracks.length) {
          const desktopSource = this.context.createMediaStreamSource(new MediaStream(audioTracks));
          this.desktopAnalyser = this.context.createAnalyser();
          this.desktopAnalyser.fftSize = 512;
          desktopSource.connect(this.desktopGain);
          this.desktopGain.connect(this.desktopAnalyser);
          this.desktopAnalyser.connect(this.destination);
        }
        if (this.micStream) {
          const micSource = this.context.createMediaStreamSource(this.micStream);
          this.micAnalyser = this.context.createAnalyser();
          this.micAnalyser.fftSize = 512;
          micSource.connect(this.micGain);
          this.micGain.connect(this.micAnalyser);
          this.micAnalyser.connect(this.destination);
        }
        audioTracks.push(...this.destination.stream.getAudioTracks());
      }

      // 4. One stream: the captured video plus the mixed audio.
      this.stream = new MediaStream([videoTrack, ...audioTracks]);

      const recorder = new MediaRecorder(this.stream, {
        mimeType: mime,
        videoBitsPerSecond: bitrateFor(settings),
        audioBitsPerSecond: 128_000
      });
      this.recorder = recorder;

      recorder.addEventListener('dataavailable', (event: BlobEvent) => {
        const blob = event.data;
        if (!blob || !blob.size) return;
        this.bytesWritten += blob.size;
        // Chunks are written in order; a failed write stops the take instead of losing silently.
        this.writeChain = this.writeChain.then(async () => {
          const buffer = await blob.arrayBuffer();
          await this.invoke('recording:chunk', this.id, buffer);
        });
        this.writeChain.catch((err) => {
          this.writeError = err instanceof Error ? err : new Error(String(err));
          try {
            if (recorder.state !== 'inactive') recorder.stop();
          } catch {
            /* already stopping */
          }
        });
      });

      recorder.addEventListener('error', (event: any) => {
        this.writeError = new Error(event?.error?.message || 'The recorder stopped unexpectedly.');
      });

      // If the user ends the share from the system UI, finish the file instead of leaving it open.
      videoTrack.addEventListener('ended', () => {
        if (this.recorder && this.recorder.state !== 'inactive') {
          try {
            this.recorder.stop();
          } catch {
            /* already stopped */
          }
        }
      });

      recorder.start(1000);
      this.segmentStart = Date.now();
      this.segments = [];
      this.bytesWritten = 0;
      this.stopped = false;
    } catch (err) {
      // Nothing has been encoded yet: remove the empty destination file so history stays honest.
      await this.invoke('recording:cancel', this.id).catch(() => {});
      this.cleanup();
      throw err;
    }
  }

  applyVolumes(settings: Pick<RecordingSettingsLike, 'micVolume' | 'desktopVolume' | 'muted'>): void {
    const muted = settings.muted;
    if (this.desktopGain) this.desktopGain.gain.value = muted ? 0 : settings.desktopVolume;
    if (this.micGain) this.micGain.gain.value = muted ? 0 : settings.micVolume;
  }

  pause(): void {
    if (!this.recorder || this.recorder.state !== 'recording') return;
    if (this.segmentStart) {
      this.segments.push(Date.now() - this.segmentStart);
      this.segmentStart = null;
    }
    this.recorder.pause();
  }

  resume(): void {
    if (!this.recorder || this.recorder.state !== 'paused') return;
    this.segmentStart = Date.now();
    this.recorder.resume();
  }

  async stop(): Promise<SavedRecording> {
    const recorder = this.recorder;
    if (!recorder) throw new Error('There is no recording to stop.');
    this.stopped = true;
    if (this.segmentStart) {
      this.segments.push(Date.now() - this.segmentStart);
      this.segmentStart = null;
    }
    const durationMs = this.elapsedMs();

    const finished = new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
    });
    if (recorder.state !== 'inactive') {
      try {
        recorder.requestData();
      } catch {
        /* the final dataavailable still fires */
      }
      recorder.stop();
    }
    await finished;
    await this.writeChain.catch(() => {});

    const meta = {
      durationMs,
      width: this.width || null,
      height: this.height || null,
      audio: this.desktopAudioActive || this.micActive
    };
    this.cleanup();

    if (this.writeError) {
      await this.invoke('recording:cancel', this.id).catch(() => {});
      throw new Error(`Recording failed while writing: ${this.writeError.message}`);
    }

    const result = await this.invoke('recording:finish', this.id, meta);
    if (!result?.ok) throw new Error(result?.error || 'The recording could not be finalized.');
    return result as SavedRecording;
  }

  async cancel(): Promise<void> {
    const id = this.id;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* already stopped */
    }
    this.cleanup();
    if (id) await this.invoke('recording:cancel', id).catch(() => {});
  }

  async screenshot(video: HTMLVideoElement | null): Promise<string> {
    if (!video || !video.videoWidth) throw new Error('There is no live capture to take a screenshot from.');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the screenshot canvas.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((value) => resolve(value), 'image/png'));
    if (!blob) throw new Error('The screenshot came back empty.');
    const result = await this.invoke('recording:save-screenshot', await blob.arrayBuffer());
    if (!result?.ok) throw new Error(result?.error || 'The screenshot could not be saved.');
    return result.file as string;
  }

  private cleanup(): void {
    try {
      this.stream?.getTracks().forEach((track) => track.stop());
    } catch {
      /* already stopped */
    }
    try {
      this.displayStream?.getTracks().forEach((track) => track.stop());
    } catch {
      /* already stopped */
    }
    try {
      this.micStream?.getTracks().forEach((track) => track.stop());
    } catch {
      /* already stopped */
    }
    this.context?.close().catch(() => {});
    this.context = null;
    this.destination = null;
    this.desktopGain = null;
    this.micGain = null;
    this.desktopAnalyser = null;
    this.micAnalyser = null;
    this.recorder = null;
    this.stream = null;
    this.displayStream = null;
    this.micStream = null;
  }
}
