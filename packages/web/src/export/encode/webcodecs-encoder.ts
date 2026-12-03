/**
 * The built-in encoder: the canvas goes straight into a WebCodecs `VideoEncoder` (no read-back
 * through the CPU), the mix into an Opus `AudioEncoder`, and both into `mp4-muxer`, whose bytes
 * go to the main process at their file positions. The index is written at the end of the file
 * (`fastStart: false`), so the muxer holds no media in memory.
 *
 * The whole mix is encoded, block by block, before the first frame, so the file holds all of the audio first and
 * then the video; players read the samples through the index, wherever they are.
 */

import type { ExportJob, VideoSettings } from '@ord/core';
import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE, frameTimestampUs } from '@ord/core';
import { Muxer, StreamTarget } from 'mp4-muxer';
import { IpcCallError } from '../../ipc.ts';
import type { Pcm } from '../audio/mix-types.ts';
import type { JobNote } from '../job-note.ts';
import { withStallingHardware } from '../test-hook.ts';
import { audioEncoderConfig, videoEncoderConfig } from './codecs.ts';
import type { Acceleration } from './codecs.ts';
import { EncoderStalledError, EncoderWatch } from './encoder-watch.ts';
import type { ExportEncoder, ExportSink } from './video-encoder.ts';

/** The WebCodecs classes the encoder uses: the browser's, or stand-ins in tests. */
export interface WebCodecsApi {
  VideoEncoder: typeof VideoEncoder;
  AudioEncoder: typeof AudioEncoder;
  VideoFrame: typeof VideoFrame;
  AudioData: typeof AudioData;
}

/** `addFrame` waits while the video encoder holds this many frames or more. */
const MAX_ENCODE_QUEUE = 4;
/** Audio is handed to the encoder a second at a time. */
const AUDIO_BLOCK_FRAMES = EXPORT_SAMPLE_RATE;
/** The muxer's bytes are sent in pieces of this size (fewer, larger IPC calls). */
const WRITE_CHUNK_BYTES = 8 * 1024 * 1024;
/** `addFrame` also waits while this much written data is still on its way to the main process. */
const MAX_PENDING_WRITE_BYTES = 64 * 1024 * 1024;

function browserWebCodecs(): WebCodecsApi {
  // A test build can make the graphics card's video encoder stall (see `withStallingHardware`).
  return withStallingHardware({ VideoEncoder, AudioEncoder, VideoFrame, AudioData });
}

function codecName(video: VideoSettings): string {
  return video.encoder.kind === 'webcodecs' && video.encoder.codec === 'av1' ? 'AV1' : 'H.264';
}

async function isSupported(check: () => Promise<{ supported?: boolean }>): Promise<boolean> {
  try {
    return (await check()).supported === true;
  } catch {
    // An invalid configuration is a TypeError: as unsupported.
    return false;
  }
}

/** What the built-in encoder is given besides the job. */
export interface WebCodecsOptions {
  /** Writes a line about a step to the application's log (one per step, never one per frame). */
  note?: JobNote;
  /**
   * The encoder the browser may use for the video: `no-preference` (the default) includes the
   * graphics card's, `prefer-software` the CPU's only.
   */
  acceleration?: Acceleration;
  /** Called about once a second while the encoder is waited for (to report progress and see a cancel). */
  onWait?: () => void;
}

/** The encoder for a job whose encoder is `webcodecs`; rejects when this computer cannot encode it. */
export async function createWebCodecsEncoder(
  job: ExportJob,
  sink: ExportSink,
  api: WebCodecsApi = browserWebCodecs(),
  options: WebCodecsOptions = {},
): Promise<ExportEncoder> {
  const { video } = job;
  const acceleration = options.acceleration ?? 'no-preference';
  const videoConfig = videoEncoderConfig(video, acceleration);
  const audioConfig = audioEncoderConfig();
  const [videoOk, audioOk] = await Promise.all([
    isSupported(() => api.VideoEncoder.isConfigSupported(videoConfig)),
    isSupported(() => api.AudioEncoder.isConfigSupported(audioConfig)),
  ]);
  if (!videoOk) {
    const settings = `${codecName(video)} video at ${video.width}×${video.height}, ${video.fps} fps`;
    throw new IpcCallError(
      'ENCODER_UNAVAILABLE',
      acceleration === 'prefer-software'
        ? `This computer has no software encoder for ${settings} in the built-in encoder. ` +
            'Choose FFmpeg in Settings → Video export, or another codec, a smaller size or a lower frame rate.'
        : `This computer cannot encode ${settings} with the built-in encoder. Choose another ` +
            'codec, a smaller size or a lower frame rate, or use ffmpeg.',
    );
  }
  if (!audioOk) {
    throw new IpcCallError(
      'ENCODER_UNAVAILABLE',
      'This computer cannot encode Opus audio with the built-in encoder. Use ffmpeg instead.',
    );
  }
  return new WebCodecsEncoder(video, videoConfig, audioConfig, sink, api, {
    note: options.note ?? (() => {}),
    hardware: acceleration !== 'prefer-software',
    ...(options.onWait ? { onWait: options.onWait } : {}),
  });
}

class WebCodecsEncoder implements ExportEncoder {
  readonly #video: VideoSettings;
  readonly #api: WebCodecsApi;
  readonly #sink: ExportSink;
  readonly #muxer: Muxer<StreamTarget>;
  readonly #videoEncoder: VideoEncoder;
  readonly #audioEncoder: AudioEncoder;
  /** The writes to the main process, one after another. */
  #writes: Promise<void> = Promise.resolve();
  #pendingBytes = 0;
  #writeDone: (() => void) | null = null;
  #nextFrame = 0;
  #audioEnded = false;
  /** The audio frames given so far: where the next block starts. */
  #audioFrames = 0;
  #cancelled = false;
  #failure: Error | null = null;
  readonly #note: JobNote;
  readonly #watch: EncoderWatch;
  /** Whether the video encoder may be the graphics card's. */
  readonly #hardwareVideo: boolean;
  #firstChunkSeen = false;
  /** Frames given to the video encoder whose chunk has not come out. */
  #outstanding = 0;

  constructor(
    video: VideoSettings,
    videoConfig: VideoEncoderConfig,
    audioConfig: AudioEncoderConfig,
    sink: ExportSink,
    api: WebCodecsApi,
    { note, hardware, onWait }: { note: JobNote; hardware: boolean; onWait?: () => void },
  ) {
    this.#note = note;
    this.#hardwareVideo = hardware;
    this.#watch = new EncoderWatch({
      hardware,
      ...(onWait ? { onWait } : {}),
      // Frames taken in and never output, found while drawing rather than at the end.
      onBacklogStall: (error) => this.#stall(error),
    });
    this.#video = video;
    this.#api = api;
    this.#sink = sink;
    this.#muxer = new Muxer({
      target: new StreamTarget({
        onData: (data, position) => this.#write(data, position),
        chunked: true,
        chunkSize: WRITE_CHUNK_BYTES,
      }),
      video: {
        codec: codecName(video) === 'AV1' ? 'av1' : 'avc',
        width: video.width,
        height: video.height,
        frameRate: video.fps,
      },
      audio: {
        codec: 'opus',
        numberOfChannels: EXPORT_AUDIO_CHANNELS,
        sampleRate: EXPORT_SAMPLE_RATE,
      },
      fastStart: false,
      firstTimestampBehavior: 'strict',
    });
    this.#videoEncoder = new api.VideoEncoder({
      output: (chunk, metadata) => {
        if (!this.#firstChunkSeen) {
          this.#firstChunkSeen = true;
          this.#note(
            `the video encoder produced its first chunk, after ${this.#nextFrame} frames were given`,
          );
        }
        this.#outstanding--;
        this.#watch.touch();
        this.#watch.backlog(this.#outstanding);
        this.#mux(() => this.#muxer.addVideoChunk(chunk, metadata));
      },
      error: (error) => this.#fail(error),
    });
    this.#videoEncoder.configure(videoConfig);
    this.#note(
      `built-in encoder configured: ${videoConfig.codec} ${videoConfig.width}x${videoConfig.height}, ` +
        `${video.fps} fps, ${Math.round((videoConfig.bitrate ?? 0) / 1000)} kbit/s, ` +
        `hardware acceleration ${videoConfig.hardwareAcceleration ?? 'default'}`,
    );
    this.#audioEncoder = new api.AudioEncoder({
      output: (chunk, metadata) => {
        this.#watch.touch();
        this.#mux(() => this.#muxer.addAudioChunk(chunk, metadata));
      },
      error: (error) => this.#fail(error),
    });
    this.#audioEncoder.configure(audioConfig);
  }

  async addAudio(block: Pcm): Promise<void> {
    this.#check();
    if (this.#audioEnded) throw new Error('The audio was ended already.');
    const [left, right] = block.channels;
    if (block.sampleRate !== EXPORT_SAMPLE_RATE || !left || !right || block.channels.length !== 2) {
      throw new Error('The mix must be 48 kHz stereo.');
    }
    const frames = left.length;
    for (let start = 0; start < frames; start += AUDIO_BLOCK_FRAMES) {
      const count = Math.min(AUDIO_BLOCK_FRAMES, frames - start);
      const planar = new Float32Array(count * 2);
      planar.set(left.subarray(start, start + count), 0);
      planar.set(right.subarray(start, start + count), count);
      const data = new this.#api.AudioData({
        format: 'f32-planar',
        sampleRate: EXPORT_SAMPLE_RATE,
        numberOfFrames: count,
        numberOfChannels: 2,
        // The blocks follow each other: the time is that of the frames given so far.
        timestamp: Math.round((this.#audioFrames * 1_000_000) / EXPORT_SAMPLE_RATE),
        data: planar,
      });
      this.#audioFrames += count;
      try {
        this.#audioEncoder.encode(data);
      } finally {
        data.close();
      }
      await this.#belowQueue(this.#audioEncoder);
      this.#check();
    }
  }

  async endAudio(): Promise<void> {
    this.#check();
    if (this.#audioEnded) throw new Error('The audio was ended already.');
    this.#audioEnded = true;
    await this.#flush(this.#audioEncoder);
    this.#check();
  }

  async addFrame(canvas: HTMLCanvasElement | OffscreenCanvas, index: number): Promise<void> {
    this.#check();
    if (!this.#audioEnded) throw new Error('The audio must be ended before the frames.');
    if (index !== this.#nextFrame) {
      throw new Error(`Frame ${index} was given where frame ${this.#nextFrame} was due.`);
    }
    if (canvas.width !== this.#video.width || canvas.height !== this.#video.height) {
      throw new Error(`The canvas is ${canvas.width}×${canvas.height}, not the video's size.`);
    }
    this.#nextFrame++;
    const fps = this.#video.fps;
    const timestamp = frameTimestampUs(index, fps);
    const frame = new this.#api.VideoFrame(canvas, {
      timestamp,
      duration: frameTimestampUs(index + 1, fps) - timestamp,
    });
    try {
      this.#videoEncoder.encode(frame, { keyFrame: index % (fps * 2) === 0 });
      this.#outstanding++;
      this.#watch.backlog(this.#outstanding);
    } finally {
      frame.close();
    }
    await this.#belowQueue(this.#videoEncoder);
    while (this.#pendingBytes > MAX_PENDING_WRITE_BYTES && !this.#stopped()) {
      await new Promise<void>((resolve) => {
        this.#writeDone = resolve;
      });
    }
    this.#check();
  }

  async finish(): Promise<void> {
    this.#check();
    await this.#flush(this.#videoEncoder);
    this.#check();
    this.#mux(() => this.#muxer.finalize());
    this.#closeEncoders();
    await this.#writes;
    this.#check();
  }

  cancel(): void {
    this.#cancelled = true;
    this.#closeEncoders();
    this.#writeDone?.();
    // Whatever waits for the encoder looks again and sees the cancel.
    this.#watch.wake();
  }

  async settled(): Promise<void> {
    // Writes already on their way end (they are never started after a cancel or a failure).
    await this.#writes;
  }

  /**
   * Resolves once `encoder` holds fewer than `MAX_ENCODE_QUEUE` items to encode; throws
   * `EncoderStalledError` when it shows no sign of life for too long meanwhile.
   */
  async #belowQueue(encoder: VideoEncoder | AudioEncoder): Promise<void> {
    const hardware = encoder === this.#videoEncoder && this.#hardwareVideo;
    while (
      encoder.encodeQueueSize >= MAX_ENCODE_QUEUE &&
      encoder.state === 'configured' &&
      !this.#stopped()
    ) {
      try {
        await this.#watch.nextSign(hardware);
      } catch (error) {
        this.#stall(error);
        throw error;
      }
    }
  }

  /** Flushes `encoder`; a stall or any failure fails the encoder (the next check throws it). */
  async #flush(encoder: VideoEncoder | AudioEncoder): Promise<void> {
    try {
      await this.#watch.guard(
        encoder.flush(),
        encoder === this.#videoEncoder && this.#hardwareVideo,
      );
    } catch (error) {
      this.#stall(error);
    }
  }

  /** Makes `error` the encoder's failure, as a stall is noted in the log. */
  #stall(error: unknown): void {
    if (error instanceof EncoderStalledError) {
      this.#note(
        `the ${error.hardware ? 'hardware' : 'software'} encoder gave no sign of life ` +
          `for ${error.timeoutMs / 1000} s after ${this.#nextFrame} frames were given`,
      );
    }
    this.#fail(error);
  }
  #stopped(): boolean {
    return this.#cancelled || this.#failure !== null;
  }

  #check(): void {
    if (this.#cancelled) throw new IpcCallError('CANCELLED', 'The export was cancelled.');
    if (this.#failure) throw this.#failure;
  }

  #fail(error: unknown): void {
    if (this.#failure || this.#cancelled) return;
    if (error instanceof IpcCallError) {
      // Already an error for the user (e.g. the main process could not write the file).
      this.#failure = error;
    } else {
      const reason = error instanceof Error ? error.message : String(error);
      this.#failure = new IpcCallError(
        'ENCODER_UNAVAILABLE',
        `The video encoder failed: ${reason}`,
      );
    }
    this.#closeEncoders();
    this.#writeDone?.();
    this.#watch.wake();
  }

  #mux(add: () => void): void {
    if (this.#stopped()) return;
    try {
      add();
    } catch (error) {
      this.#fail(error);
    }
  }

  #closeEncoders(): void {
    this.#watch.stop();
    for (const encoder of [this.#videoEncoder, this.#audioEncoder]) {
      if (encoder.state !== 'closed') encoder.close();
    }
  }

  /** Queues the muxer's bytes for the main process (copied: the muxer reuses its buffers). */
  #write(data: Uint8Array, position: number): void {
    if (this.#stopped()) return;
    const bytes = data.slice().buffer;
    this.#pendingBytes += bytes.byteLength;
    this.#writes = this.#writes.then(async () => {
      if (this.#stopped()) return;
      try {
        await this.#sink.writeFile(position, bytes);
      } catch (error) {
        this.#fail(error);
      } finally {
        this.#pendingBytes -= bytes.byteLength;
        this.#writeDone?.();
        this.#writeDone = null;
      }
    });
  }
}
