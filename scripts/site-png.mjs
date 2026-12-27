// The size of a PNG file, from its header: the IHDR chunk always comes first.
import { closeSync, openSync, readSync } from 'node:fs';

/** @param {string} file */
export function pngSize(file) {
  const header = Buffer.alloc(24);
  const handle = openSync(file, 'r');
  try {
    readSync(handle, header, 0, header.length, 0);
  } finally {
    closeSync(handle);
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}
