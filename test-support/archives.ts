/** Zip archives for tests (beatmap sets and skins), made at test time. */
import zlib from 'node:zlib';

export interface ZipEntry {
  /** Written to the archive verbatim, so unsafe names can be produced on purpose. */
  name: string;
  /**
   * The name's bytes as written, instead of `name` in UTF-8, and without the UTF-8 flag: the
   * names of archives made by tools that wrote the system's code page (Shift-JIS and others).
   */
  nameBytes?: Uint8Array;
  data: string | Uint8Array;
  /** Store the data deflated instead of uncompressed. */
  deflate?: boolean;
  /** Uncompressed size to declare in the headers; lies when it differs from the real size. */
  declaredSize?: number;
  /**
   * The central directory's external attributes: the high 16 bits are a Unix file mode
   * (`0o120777 << 16` makes the entry a symbolic link).
   */
  externalAttributes?: number;
  /** General purpose flags to add (`1`: the entry claims to be encrypted). */
  flags?: number;
  /** The compression method to declare instead (the data is written as given). */
  method?: number;
}

/**
 * Builds a zip archive in memory with plain JavaScript (entries are stored
 * uncompressed unless `deflate` is set). Names are flagged as UTF-8 unless given as
 * `nameBytes`.
 */
export function makeZip(entries: readonly ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = entry.nameBytes ? Buffer.from(entry.nameBytes) : Buffer.from(entry.name, 'utf-8');
    const flags = (entry.nameBytes ? 0 : 0x0800) | (entry.flags ?? 0); // UTF-8 names
    const data =
      typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf-8') : Buffer.from(entry.data);
    const crc = zlib.crc32(data);
    const payload = entry.deflate ? zlib.deflateRawSync(data) : data;
    const method = entry.method ?? (entry.deflate ? 8 : 0);
    const declaredSize = entry.declaredSize ?? data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(flags, 6);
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
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(0x00210000, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(declaredSize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((entry.externalAttributes ?? 0) >>> 0, 38);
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
