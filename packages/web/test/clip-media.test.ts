import { describe, expect, it } from 'vitest';
import type { ClipLayer, EditTimeline } from '@ord/core/edit';
import { mediaNeeds, mediaSources } from '../src/export/clip-media.ts';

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
    expect(sources.get('v1')).toEqual({ file: { file: FILE_A, loop: true }, pictures: [] });
    expect(sources.get('v2')).toEqual({ file: { file: FILE_A, loop: false }, pictures: [] });
    expect(sources.get('i1')).toEqual({ file: { file: FILE_B, loop: false }, pictures: [] });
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

describe('the pictures inside the other clips of a time line', () => {
  const framed = (sha256: string) => ({
    asset: { sha256, type: 'gif', name: 'me.gif' },
    frame: { x: 0, y: 0, scale: 1 },
  });
  const FILE_C = 'c'.repeat(64);
  const FILE_D = 'd'.repeat(64);
  const sources = mediaSources(
    timeline([
      {
        ...clip('tag', 'playerInfo', {}),
        styleId: 'builtin:playerInfo.classic',
        player: { avatar: framed(FILE_A) },
      },
      {
        ...clip('board', 'leaderboard', {}),
        styleId: 'builtin:leaderboard.avatar',
        rows: { edits: { 's:1': { avatar: framed(FILE_B) } }, added: [] },
      },
      {
        kind: 'scene',
        id: 'card',
        scene: 'playerCard',
        styleId: 'builtin:playerCard.plain',
        options: {},
        player: {
          cover: framed(FILE_C),
          badges: { removed: [], added: [{ id: 'a', picture: framed(FILE_D).asset, label: '' }] },
        },
      },
    ]),
  );

  it('are listed for each clip', () => {
    expect(sources.get('tag')).toEqual({ file: null, pictures: [FILE_A] });
    expect(sources.get('board')).toEqual({ file: null, pictures: [FILE_B] });
    expect(sources.get('card')?.pictures.toSorted()).toEqual([FILE_C, FILE_D]);
  });

  it('are needed at the time they are drawn at: a card’s own, the video’s in an element', () => {
    const tag = { kind: 'element', clipId: 'tag', clock: null, offline: null };
    const card = { kind: 'scene', clipId: 'card', sceneTime: 40 };
    const plans = [[tag], [tag, card]] as unknown as ClipLayer[][];
    const { files, pictures } = mediaNeeds(sources, plans, [1000, 1010]);
    expect(files).toEqual([]);
    expect(pictures.map(({ clip, file, time }) => [clip, file[0], time])).toEqual([
      ['tag', 'a', 1000],
      ['tag', 'a', 1010],
      ['card', 'c', 40],
      ['card', 'd', 40],
    ]);
  });
});
