import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

/**
 * Reads the entries of a zip archive whose name passes `filter` into memory
 * as UTF-8 text. A small reader for the test data (`.osz` and `.osk`
 * archives): stored and deflated entries, no ZIP64, no encryption.
 */
export async function readZipTextEntries(
  zipPath: string,
  filter: (entryName: string) => boolean,
): Promise<Map<string, string>> {
  const zip = readFileSync(zipPath);
  const result = new Map<string, string>();

  // The end of central directory record: at least 22 bytes from the end,
  // followed by a comment of up to 65535 bytes.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(`${zipPath}: not a zip archive`);
  const count = zip.readUInt16LE(end + 10);
  let offset = zip.readUInt32LE(end + 16);

  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(offset) !== 0x02014b50)
      throw new Error(`${zipPath}: bad central directory`);
    const flags = zip.readUInt16LE(offset + 8);
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    // Bit 11: the name is UTF-8; otherwise code page 437, which the test
    // archives only use for ASCII names.
    const name = zip.toString(
      flags & 0x800 ? 'utf8' : 'latin1',
      offset + 46,
      offset + 46 + nameLength,
    );
    offset += 46 + nameLength + extraLength + commentLength;
    if (!filter(name)) continue;

    if (zip.readUInt32LE(localOffset) !== 0x04034b50)
      throw new Error(`${zipPath}: bad local header`);
    const dataStart =
      localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    let content: Buffer;
    if (method === 0) content = data;
    else if (method === 8) content = inflateRawSync(data);
    else throw new Error(`${zipPath}: unsupported compression method ${method} for ${name}`);
    result.set(name, content.toString('utf-8'));
  }
  return result;
}
