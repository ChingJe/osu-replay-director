/** The values typed for each player of a card of two plays: of the card, and of the player. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { cardLookKey } from '../src/edit/card-look.ts';
import { ownValuesOf } from '../src/edit/clip-look.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipOfPlay, clipsOfPlay } from '../src/edit/plays.ts';
import { jobAssetHashes } from '../src/style-packs/style-assets.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { BOTH } from './two-plays-fixtures.ts';
import { OTHER_PAIR, PAIR_STYLES, pairCard, withCards } from './two-plays-card-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OWN = {
  asset: { sha256: PICTURE, type: 'png' as const, name: 'me.png' },
  frame: { x: 0.5, y: 0, scale: 2 },
};
const context: EditContext = { ...CTX, facts: BOTH, styles: PAIR_STYLES };
const edited = (value: EditTimeline, ...edits: TimelineEdit[]): EditTimeline =>
  edits.reduce((now, edit) => ok(now, edit, context).timeline, value);
const cardOf = (value: EditTimeline, id = 'card'): SceneClip =>
  clipPlaces(value).get(id)!.clip as SceneClip;
const two = (): EditTimeline =>
  withCards(pairCard('card', 63_000, 61_000), pairCard('other', 63_000, 61_000));
const name = (value: string, play?: 2): TimelineEdit => ({
  op: 'setPlayer',
  clips: ['card'],
  ...(play === undefined ? {} : { play }),
  field: 'name',
  value,
});

describe('the values typed for the players of a card', () => {
  it('are kept for each player, and no other card takes them', () => {
    const after = edited(two(), name('Invented'), name('Made Up', 2));
    expect(cardOf(after)).toMatchObject({
      player: { name: 'Invented' },
      secondPlayer: { name: 'Made Up' },
    });
    expect(cardOf(after, 'other')).toEqual(cardOf(two(), 'other'));
  });

  it('stay with the player when the sides or the style change', () => {
    const typed = edited(two(), name('Invented'), name('Made Up', 2));
    const after = edited(
      typed,
      { op: 'swapSides' },
      { op: 'setLook', clips: ['card'], styleId: OTHER_PAIR.id },
    );
    const { player, secondPlayer } = cardOf(after);
    expect({ player, secondPlayer }).toEqual({
      player: { name: 'Invented' },
      secondPlayer: { name: 'Made Up' },
    });
  });

  it('go back to the data for one player alone', () => {
    const typed = edited(two(), name('Invented'), name('Made Up', 2));
    const after = cardOf(edited(typed, { op: 'resetPlayer', clips: ['card'], play: 2 }));
    expect(after.secondPlayer).toBeUndefined();
    expect(after.player).toEqual({ name: 'Invented' });
    expect(refused(two(), { op: 'resetPlayer', clips: ['card'], play: 2 }, context)).toMatch(
      /no player value/,
    );
  });

  it('are filled in and framed for the player named', () => {
    const after = edited(
      two(),
      { op: 'fillPlayer', clips: ['card'], play: 2, player: { name: 'Made Up', country: 'FI' } },
      {
        op: 'setPlayerPictures',
        play: 2,
        field: 'avatar',
        pictures: [{ clip: 'card', value: OWN }],
      },
    );
    expect(cardOf(after).secondPlayer).toEqual({ name: 'Made Up', country: 'FI', avatar: OWN });
    expect(cardOf(after).player).toBeUndefined();
  });

  it('are not for the second player of a clip of one play', () => {
    const one = withCards({
      ...pairCard('card', 63_000, 61_000),
      styleId: 'builtin:results.arc',
      options: {},
    });
    expect(refused(one, name('Made Up', 2), context)).toMatch(/does not show/);
  });

  it('are part of what is drawn', () => {
    const plain = pairCard('card', 0, null);
    const first = { ...plain, player: { name: 'Invented' } };
    const second = { ...plain, secondPlayer: { name: 'Invented' } };
    expect(new Set([plain, first, second].map(cardLookKey)).size).toBe(3);
    expect(ownValuesOf(second)).toMatchObject({ secondPlayer: { name: 'Invented' } });
  });

  it('are the player of the play the clips are asked for', () => {
    const typed = edited(two(), name('Invented'), name('Made Up', 2));
    const shown = ([1, 2] as const).map((play) => cardOf(clipsOfPlay(typed, play) as EditTimeline));
    expect(shown.map((card) => card.player)).toEqual([{ name: 'Invented' }, { name: 'Made Up' }]);
    expect(shown.map((card) => card.secondPlayer)).toEqual([undefined, undefined]);
    expect(clipOfPlay(scene('one', 0, 1000), 2)).toBeNull();
  });

  it('name a file of the project, which goes with it', () => {
    const value = edited(two(), {
      op: 'setPlayer',
      clips: ['card'],
      play: 2,
      field: 'avatar',
      value: OWN,
    });
    expect([...jobAssetHashes({ clips: [cardOf(value)] }, PAIR_STYLES)]).toContain(PICTURE);
    expect(assetUses(value, PICTURE, PAIR_STYLES).pictures).toMatchObject([
      { id: 'card', fields: ['avatar'] },
    ]);
    const removed = removeAssetUses(value, PICTURE, PAIR_STYLES);
    expect(removed.ok && cardOf(removed.timeline)).toEqual(cardOf(two()));
  });

  it('are checked, and have no place in a video of one play', () => {
    const wrong = { ...pairCard('card', 63_000, 61_000), secondPlayer: { name: 7 } } as never;
    expect(problemOf(withCards(wrong))).toMatch(/secondPlayer\.name/);
    const problemWith = (extra: Partial<SceneClip>) =>
      problemOf(timeline({ video: [videoTrack('cards', [scene('card', 0, 5000, extra)])] }));
    expect(problemWith({ player: { name: 'Made Up' } })).toBeNull();
    expect(problemWith({ secondPlayer: { name: 'Made Up' } })).not.toBeNull();
  });
});
