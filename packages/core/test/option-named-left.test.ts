/** A card of one play in a style whose own option reads like the side of a play. */
import { expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { comparesPlays } from '../src/edit/plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { LEFT_PLAY_KEY } from '../src/styles/comparison-option.ts';
import { keptKeyOf } from '../src/styles/kept-options.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { isOfferedIn } from '../src/styles/style-shape.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, problemOf } from './edit-ops-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

const OWN_LEFT = {
  key: 'left',
  kind: 'enum',
  label: 'Shown on the left',
  default: 'first',
  choices: [
    { value: 'first', label: 'First try' },
    { value: 'second', label: 'Second try' },
  ],
};
const pack = validateStylePack(
  {
    ...minimalPack(),
    formatVersion: 3,
    id: 'example:results.tries',
    type: 'results',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    root: [{ type: 'text', text: '{var(--left)}', size: 40 }],
    params: [OWN_LEFT],
  },
  ['style.json'],
);
if (!pack.ok) throw new Error(pack.errors.map(({ message }) => message).join('\n'));
const TRIES = packStyleDefinition(pack.pack.manifest, [], 'a'.repeat(64));
const styles = registryWithPacks(BUILTIN_STYLES, [TRIES]);
const context = { ...CTX, styles };
const withCard = (extra: Partial<SceneClip>): EditTimeline =>
  timeline({
    video: [videoTrack('cards', [scene('card', 0, 5000, { scene: 'results', ...extra })])],
  });

it.each(['first', 'second'])('is opened with the value %s and stays of one play', (left) => {
  const stored = withCard({ styleId: TRIES.id, options: { left } });
  expect(problemOf(stored)).toBeNull();
  expect(comparesPlays(clipOf(stored, 'card')!)).toBe(false);
});

it('can be chosen, keeps the value set, and is offered to a video of one play', () => {
  const chosen = ok(
    withCard({ styleId: 'builtin:results.arc' }),
    { op: 'setLook', clips: ['card'], styleId: TRIES.id },
    context,
  ).timeline;
  const set = ok(
    chosen,
    { op: 'setLook', clips: ['card'], option: { key: 'left', value: 'second' } },
    context,
  ).timeline;
  expect((clipOf(set, 'card') as SceneClip).options).toEqual({ left: 'second' });
  const offered = (twoPlays: boolean) =>
    isOfferedIn(styles, TRIES, { shape: 'horizontal', twoPlays });
  expect([offered(false), offered(true)]).toEqual([true, false]);
});

it('differs from the side of a play, which a time line of one play has nowhere', () => {
  const of = withCard({ styleId: TRIES.id, options: { [LEFT_PLAY_KEY]: 'first' } });
  expect(problemOf(of)).toMatch(/needs a second play/);
  expect(keptKeyOf(LEFT_PLAY_KEY)).toBeNull();
});
