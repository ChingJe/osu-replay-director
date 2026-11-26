/**
 * Records the level of a stream every 10 ms (RMS and peak of both channels together) from blocks
 * of any length, from when it is started to when it is stopped; the tests read what a stretch of
 * the player's output played.
 */

/** The most blocks kept (about 4 minutes). */
const MAX_BLOCKS = 24_000;

export class LevelRecorder {
  private readonly rms: number[] = [];
  private readonly peak: number[] = [];
  private readonly block: number;
  private frames = 0;
  private sum = 0;
  private top = 0;

  constructor(sampleRate: number) {
    this.block = Math.round(sampleRate / 100);
  }

  push(left: Float32Array, right: Float32Array): void {
    for (let k = 0; k < left.length; k++) {
      const l = left[k]!;
      const r = right[k]!;
      this.sum += l * l + r * r;
      this.top = Math.max(this.top, Math.abs(l), Math.abs(r));
      if (++this.frames === this.block) {
        if (this.rms.length < MAX_BLOCKS) {
          this.rms.push(Math.sqrt(this.sum / (2 * this.block)));
          this.peak.push(this.top);
        }
        this.frames = 0;
        this.sum = 0;
        this.top = 0;
      }
    }
  }

  result(): { rms: number[]; peak: number[] } {
    return { rms: this.rms, peak: this.peak };
  }
}
