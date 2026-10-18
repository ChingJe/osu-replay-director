/**
 * Synthetic test data generated at test time: zip archives, small `.osu`
 * files and silent audio. Nothing here is a third-party asset.
 */
import zlib from 'node:zlib';

export interface ZipEntry {
  /** Written to the archive verbatim, so unsafe names can be produced on purpose. */
  name: string;
  data: string | Uint8Array;
  /** Store the data deflated instead of uncompressed. */
  deflate?: boolean;
  /** Uncompressed size to declare in the headers; lies when it differs from the real size. */
  declaredSize?: number;
}

/**
 * Builds a zip archive in memory with plain JavaScript (entries are stored
 * uncompressed unless `deflate` is set). Names are flagged as UTF-8.
 */
export function makeZip(entries: readonly ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf-8');
    const data =
      typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf-8') : Buffer.from(entry.data);
    const crc = zlib.crc32(data);
    const payload = entry.deflate ? zlib.deflateRawSync(data) : data;
    const method = entry.deflate ? 8 : 0;
    const declaredSize = entry.declaredSize ?? data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0x00210000, 10); // DOS time/date (1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(declaredSize, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, payload);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(0x00210000, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(declaredSize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export interface OsuFileOptions {
  version?: string;
  mode?: number;
  title?: string;
  audio?: string;
  background?: string;
}

/** A small but valid `.osu` file: two circles, a slider and a spinner, 4 seconds long. */
export function makeOsuFile(options: OsuFileOptions = {}): string {
  const {
    version = 'Easy',
    mode = 0,
    title = 'Test Song',
    audio = 'audio.mp3',
    background = 'bg.jpg',
  } = options;
  return [
    'osu file format v14',
    '',
    '[General]',
    `AudioFilename: ${audio}`,
    `Mode: ${mode}`,
    '',
    '[Metadata]',
    `Title:${title}`,
    'Artist:Test Artist',
    'Creator:Test Mapper',
    `Version:${version}`,
    '',
    '[Difficulty]',
    'HPDrainRate:4',
    'CircleSize:3.5',
    'OverallDifficulty:6',
    'ApproachRate:7',
    'SliderMultiplier:1.4',
    'SliderTickRate:1',
    '',
    '[Events]',
    `0,0,"${background}",0,0`,
    '',
    '[TimingPoints]',
    '0,500,4,1,0,100,1,0',
    '',
    '[HitObjects]',
    '100,100,1000,5,0,0:0:0:0:',
    '200,100,1500,1,0,0:0:0:0:',
    '300,100,2000,2,0,L|400:100,1,100',
    '256,192,3000,12,0,4000,0:0:0:0:',
    '',
  ].join('\n');
}

/** A silent 16-bit mono PCM WAV file of `durationMs` milliseconds. */
export function makeSilentWav(durationMs: number, sampleRate = 8000): Buffer {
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
  return wav;
}
