/** The framing of a clip's own pictures: no part of its look, given by each layer of it instead. */
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import type { FramedPicture } from '../src/index.ts';
import { framePlanAt, clipLayers, lookKey, styledLookKey } from '../src/edit/index.ts';
import type { ElementClip, SceneClip, StyledLook } from '../src/edit/index.ts';
import { FACTS, element, scene, timeline as timelineOf, videoTrack } from './edit-fixtures.ts';
import { clipOf } from './edit-ops-fixtures.ts';

const picture = (x: number, sha256 = 'a'.repeat(64)): FramedPicture => ({
  asset: { sha256, type: 'png', name: 'mine.png' },
  frame: { x, y: 0, scale: 2 },
});

const LOOK: StyledLook = {
  type: 'leaderboard',
  styleId: 'builtin:leaderboard.arc',
  options: {},
  theme: {} as StyledLook['theme'],
};

describe('the key of a look with pictures of its own', () => {
  const looks: Record<string, (value: FramedPicture) => StyledLook> = {
    avatar: (avatar) => ({ ...LOOK, player: { name: 'Someone', avatar } }),
    cover: (cover) => ({ ...LOOK, player: { cover } }),
    'typed row': (avatar) => ({ ...LOOK, rows: { edits: { 's:1': { avatar } }, added: [] } }),
    'added row': (avatar) => ({
      ...LOOK,
      rows: {
        edits: {},
        added: [
          { id: 'x', name: 'N', score: 1, accuracy: 1, combo: 1, mods: '', pp: null, avatar },
        ],
      },
    }),
    'best score': (cover) => ({ ...LOOK, topPlays: { edits: { 's:1': { cover } }, added: [] } }),
  };
  for (const [name, look] of Object.entries(looks)) {
    it(`is the same however the picture of the ${name} is framed, and another for another picture`, () => {
      expect(lookKey(look(picture(0.5)))).toBe(lookKey(look(picture(-1))));
      expect(lookKey(look(picture(0.5, 'b'.repeat(64))))).not.toBe(lookKey(look(picture(0.5))));
      expect(lookKey(look({ ...picture(0.5), asset: null }))).not.toBe(lookKey(look(picture(0.5))));
    });
  }
});

describe('the layers of two clips of one picture framed otherwise', () => {
  it('have one look, and each its own framing', () => {
    const timeline = timelineOf({
      video: [
        videoTrack('tags', [
          element('a', 'playerInfo', 0, 4000),
          element('b', 'playerInfo', 4000, 4000),
        ]),
        videoTrack('cards', [scene('card', 9000, 3000, { scene: 'results' })]),
      ],
    });
    const [a, b] = ['a', 'b'].map((id) => clipOf(timeline, id) as ElementClip);
    a!.player = { avatar: picture(1) };
    b!.player = { avatar: picture(-1) };
    const card = clipOf(timeline, 'card') as SceneClip;
    card.player = { cover: picture(0.25) };
    const at = (clip: ElementClip | SceneClip) =>
      clipLayers(
        framePlanAt(
          {
            timeline,
            facts: onePlay(FACTS),
            frameMs: 20,
            offline: new Map(),
            resolvedRects: new Map(),
          },
          clip.start + 1,
          clip.start + 1,
        ).layers,
      ).find((layer) => layer.clipId === clip.id);
    const [first, second, third] = [at(a!), at(b!), at(card)];
    expect(first).toMatchObject({ look: styledLookKey(a!), own: { player: a!.player } });
    expect(second).toMatchObject({ look: styledLookKey(a!), own: { player: b!.player } });
    expect(third).toMatchObject({ look: styledLookKey(card), own: { player: card.player } });
  });
});
