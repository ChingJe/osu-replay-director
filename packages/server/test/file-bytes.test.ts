import { truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { VideoProblem } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkMediaFile, inProcessChecks } from '../src/assets/media-check.ts';
import { openFileBytes } from '../src/fs/file-bytes.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

describe('openFileBytes', () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(() => removeTempRoot(root));

  it('reads parts of a file, and says so in the old words when the file gets shorter meanwhile', () => {
    const file = path.join(root, 'a.bin');
    writeFileSync(file, new Uint8Array(100).fill(7));
    const opened = openFileBytes(file);
    expect(opened.bytes.length).toBe(100);
    expect([...opened.bytes.read(10, 3)]).toEqual([7, 7, 7]);
    truncateSync(file, 20);
    expect(() => opened.bytes.read(50, 10)).toThrow(
      new VideoProblem('The video file is cut short.'),
    );
    opened.close();
    const other = openFileBytes(file, 'The file is cut short.');
    truncateSync(file, 5);
    expect(() => other.bytes.read(10, 2)).toThrow('The file is cut short.');
    other.close();
  });

  it('keeps the answers of Add file for a file that is not a video, and NOT_FOUND for one that is missing', async () => {
    const file = path.join(root, 'junk.mp4');
    writeFileSync(file, new Uint8Array(40));
    const key = '0'.repeat(64);
    await expect(checkMediaFile(file, key, inProcessChecks)).rejects.toThrow(
      /not a video, sound or picture file/,
    );
    await expect(checkMediaFile(path.join(root, 'none.mp4'), key, inProcessChecks)).rejects.toThrow(
      'That file could not be read.',
    );
  });
});
