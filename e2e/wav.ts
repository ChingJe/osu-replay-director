/** Synthetic WAV audio for tests, made at test time. */

export interface WavOptions {
  /** Default: 8000. */
  readonly sampleRate?: number;
  /** A steady sine over the whole file; silence when absent (clicks are added on top). */
  readonly tone?: { readonly frequency: number; readonly amplitude: number };
  /** A short sine click every `everyMs`, starting at 0; silence when absent. */
  readonly clicks?: {
    readonly everyMs: number;
    /** Default: 880 Hz. */
    readonly frequency?: number;
    /** Default: 30 ms. */
    readonly lengthMs?: number;
    /** Peak amplitude, 0-1; the click fades out linearly. Default: 0.3. */
    readonly amplitude?: number;
  };
}

/** A 16-bit mono PCM WAV file of `durationMs` milliseconds. */
export function wavFile(durationMs: number, options: WavOptions = {}): Buffer {
  const sampleRate = options.sampleRate ?? 8000;
  const samples = Math.round((sampleRate * durationMs) / 1000);
  const dataBytes = samples * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16); // fmt chunk size
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28); // byte rate
  wav.writeUInt16LE(2, 32); // block align
  wav.writeUInt16LE(16, 34); // bits per sample
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  const { tone } = options;
  if (tone) {
    for (let i = 0; i < samples; i++) {
      const value = Math.sin((2 * Math.PI * tone.frequency * i) / sampleRate) * tone.amplitude;
      wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
    }
  }
  const clicks = options.clicks;
  if (!clicks) return wav;
  const { everyMs, frequency = 880, lengthMs = 30, amplitude = 0.3 } = clicks;
  const period = Math.round((sampleRate * everyMs) / 1000);
  const clickSamples = Math.round((sampleRate * lengthMs) / 1000);
  for (let i = 0; i < samples; i++) {
    const sinceClick = i % period;
    const value =
      sinceClick < clickSamples
        ? Math.sin((2 * Math.PI * frequency * i) / sampleRate) *
          amplitude *
          (1 - sinceClick / clickSamples)
        : 0;
    wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return wav;
}
