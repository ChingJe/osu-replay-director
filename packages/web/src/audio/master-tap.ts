/**
 * What a test build records of the page's main audio output (the player's music and hit sounds):
 * the level that reaches the speakers every 10 ms. It is only used when the build has the test hooks.
 */

class MasterTap {
  private timer: ReturnType<typeof setInterval> | null = null;
  private analyser: AnalyserNode | null = null;
  private samples = new Float32Array(480);
  private rms: number[] = [];
  private peak: number[] = [];
  private recording = false;

  /** Listens to `node`'s output from now on. */
  attach(node: AudioNode): void {
    const analyser = node.context.createAnalyser();
    analyser.fftSize = 512;
    node.connect(analyser);
    this.analyser = analyser;
    this.samples = new Float32Array(analyser.fftSize);
    this.timer ??= setInterval(() => this.read(), 10);
  }

  private read(): void {
    if (!this.recording || this.analyser === null) return;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    let top = 0;
    for (const sample of this.samples) {
      sum += sample * sample;
      top = Math.max(top, Math.abs(sample));
    }
    this.rms.push(Math.sqrt(sum / this.samples.length));
    this.peak.push(top);
    // About 4 minutes at most.
    if (this.rms.length > 24_000) this.recording = false;
  }

  start(): void {
    this.rms = [];
    this.peak = [];
    this.recording = true;
  }

  stop(): { rms: number[]; peak: number[] } {
    this.recording = false;
    return { rms: this.rms, peak: this.peak };
  }
}

/** The one tap of the page. */
export const masterTap = new MasterTap();
