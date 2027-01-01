import { describe, expect, it } from 'vitest';
import { PerPlay } from '@ord/core/edit';
import type { ClipLayer, EditTimeline } from '@ord/core/edit';
import {
  flagCodesOf,
  mediaNeeds,
  mediaSources,
  websitePicturesOf,
} from '../src/export/clip-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';

const FILE_A = 'a'.repeat(64);
const FILE_B = 'b'.repeat(64);

const clip = (id: string, type: string, options: Record<string, unknown>) => ({
  kind: 'element',
  id,
  type,
  styleId: type === 'video' ? 'builtin:video.plain' : 'builtin:image.plain',
  options,
});

const NONE = websitePicturesOf(null, null);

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
    expect(sources.get('v1')).toEqual({
      file: { file: FILE_A, loop: true },
      pictures: [],
      website: [],
    });
    expect(sources.get('v2')).toEqual({
      file: { file: FILE_A, loop: false },
      pictures: [],
      website: [],
    });
    expect(sources.get('i1')).toEqual({
      file: { file: FILE_B, loop: false },
      pictures: [],
      website: [],
    });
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
        styleId: 'builtin:playerCard.arc',
        options: {},
        player: {
          cover: framed(FILE_C),
          badges: { removed: [], added: [{ id: 'a', picture: framed(FILE_D).asset, label: '' }] },
        },
      },
    ]),
  );

  it('are listed for each clip', () => {
    expect(sources.get('tag')).toEqual({ file: null, pictures: [FILE_A], website: [] });
    expect(sources.get('board')).toMatchObject({ pictures: [FILE_B], website: ['rows'] });
    expect(sources.get('card')?.website).toEqual(['player', 'card']);
    expect(sources.get('card')?.pictures.toSorted()).toEqual([FILE_C, FILE_D]);
  });

  it('are needed at the time of their clip', () => {
    const tag = (clock: number) => ({ kind: 'element', clipId: 'tag', clock, offline: null });
    const card = { kind: 'scene', clipId: 'card', sceneTime: 40 };
    const plans = [[tag(20)], [tag(30), card]] as unknown as ClipLayer[][];
    const { files, pictures } = mediaNeeds(sources, plans, new PerPlay(NONE));
    expect(files).toEqual([]);
    expect(pictures.map(({ clip, file, time }) => [clip, file[0], time])).toEqual([
      ['tag', 'a', 20],
      ['tag', 'a', 30],
      ['card', 'c', 40],
      ['card', 'd', 40],
    ]);
  });
});

describe('the website’s pictures a video shows', () => {
  const PLAYER = '1'.repeat(64);
  const RIVAL = '2'.repeat(64);
  const COVER = '3'.repeat(64);
  const website = websitePicturesOf(
    {
      player: { userId: 7 },
      avatars: [
        { userId: 8, sha256: RIVAL },
        { userId: 7, sha256: PLAYER },
      ],
    } as never,
    { pictures: { 'https://assets.ppy.sh/a.gif': COVER } } as never,
  );
  const card = (options: object, player?: object) => ({
    kind: 'scene',
    id: 'card',
    scene: 'playerCard',
    styleId: 'builtin:playerCard.arc',
    options,
    ...(player === undefined ? {} : { player }),
  });
  const shownBy = (clips: object[], layer: object): [string, number][] => {
    const plan = [layer] as unknown as ClipLayer[];
    const { files, pictures } = mediaNeeds(
      mediaSources(timeline(clips)),
      [plan],
      new PerPlay(website),
    );
    expect(files).toEqual([]);
    return pictures.map(({ file, time }) => [file, time]);
  };
  const elementLayer = (clipId: string) => ({ kind: 'element', clipId, clock: 50, offline: null });

  it('are needed by an element that draws the player’s, at the time of its clip', () => {
    const tag = { ...clip('tag', 'playerInfo', {}), styleId: 'builtin:playerInfo.classic' };
    expect(shownBy([tag], elementLayer('tag'))).toEqual([[pictureKey(PLAYER), 50]]);
    const text = clip('text', 'text', { text: 'hello' });
    expect(shownBy([text], elementLayer('text'))).toEqual([]);
  });

  it('are those of the play the clip reads', () => {
    const classic = { styleId: 'builtin:playerInfo.classic' };
    const clips = ['tag', 'tag-2'].map((id) => ({ ...clip(id, 'playerInfo', {}), ...classic }));
    const plan = [elementLayer('tag'), { ...elementLayer('tag-2'), play: 2 }];
    const second = websitePicturesOf(
      { player: { userId: 8 }, avatars: [{ userId: 8, sha256: RIVAL }] } as never,
      null,
    );
    const { pictures } = mediaNeeds(
      mediaSources(timeline(clips)),
      [plan as unknown as ClipLayer[]],
      new PerPlay(website, [[2, second]]),
    );
    expect(pictures.map(({ clip: id, file }) => [id, file])).toEqual([
      ['tag', pictureKey(PLAYER)],
      ['tag-2', pictureKey(RIVAL)],
    ]);
  });

  it('are needed by a leaderboard that draws those of its rows', () => {
    const board = (styleId: string) => ({ ...clip('board', 'leaderboard', {}), styleId });
    expect(shownBy([board('builtin:leaderboard.avatar')], elementLayer('board'))).toEqual([
      [pictureKey(RIVAL), 50],
      [pictureKey(PLAYER), 50],
    ]);
    expect(shownBy([board('builtin:leaderboard.classic')], elementLayer('board'))).toEqual([]);
  });

  it('are needed by a card, with its covers and badges, unless the player’s was chosen', () => {
    const layer = { kind: 'scene', clipId: 'card', sceneTime: 40 };
    expect(shownBy([card({})], layer)).toEqual([
      [pictureKey(PLAYER), 40],
      [pictureKey(COVER), 40],
    ]);
    const avatar = {
      asset: { sha256: FILE_A, type: 'gif', name: 'me.gif' },
      frame: { x: 0, y: 0, scale: 1 },
    };
    expect(shownBy([card({}, { avatar })], layer)).toEqual([
      [FILE_A, 40],
      [pictureKey(COVER), 40],
    ]);
  });
});

describe('the flags an export loads', () => {
  it('are those of both players and of the countries typed into clips, each once', () => {
    const typed = (country: string | null) => ({ player: { country } });
    const clips = [typed('NP'), typed('FI'), typed('XX'), typed(null), { player: {} }, {}];
    const players = [{ countryCode: 'FI' }, { countryCode: 'JP' }, { countryCode: 'XX' }, null];
    expect(flagCodesOf(timeline(clips), players)).toEqual(['FI', 'JP', 'NP']);
  });

  it('have the country typed for the second player of a card', () => {
    const card = { player: { country: 'NP' }, secondPlayer: { country: 'FI' } };
    expect(flagCodesOf(timeline([card]), []).sort()).toEqual(['FI', 'NP']);
  });

  it('are none when no country is known', () => {
    expect(flagCodesOf(timeline([{}]), [{ countryCode: null }, undefined])).toEqual([]);
  });
});
