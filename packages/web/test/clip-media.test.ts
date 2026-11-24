import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '@ord/core/edit';
import { mediaSources } from '../src/export/clip-media.ts';

const FILE_A = 'a'.repeat(64);
const FILE_B = 'b'.repeat(64);

const clip = (id: string, type: string, options: Record<string, unknown>) => ({
  kind: 'element',
  id,
  type,
  styleId: type === 'video' ? 'builtin:video.plain' : 'builtin:image.plain',
  options,
});

const timeline = (clips: object[]): EditTimeline =>
  ({ video: [{ clips: clips.slice(0, 2) }, { clips: clips.slice(2) }] }) as unknown as EditTimeline;

describe('the media of a time line by clip', () => {
  it('carries each clip’s own file and looping, also for clips of one file', () => {
    const sources = mediaSources(
      timeline([
        clip('v1', 'video', { file: FILE_A, loop: true }),
        clip('v2', 'video', { file: FILE_A }),
        clip('i1', 'image', { file: FILE_B, loop: false }),
      ]),
    );
    expect(sources.get('v1')).toEqual({ file: FILE_A, loop: true });
    expect(sources.get('v2')).toEqual({ file: FILE_A, loop: false });
    expect(sources.get('i1')).toEqual({ file: FILE_B, loop: false });
  });

  it('adds nothing for a clip with no file, or one that is not a picture or video', () => {
    const sources = mediaSources(
      timeline([
        clip('v1', 'video', { file: '' }),
        clip('v2', 'video', {}),
        clip('t1', 'text', { text: 'hello' }),
        { kind: 'background', id: 'b1' },
      ]),
    );
    expect([...sources.keys()]).toEqual([]);
  });
});
