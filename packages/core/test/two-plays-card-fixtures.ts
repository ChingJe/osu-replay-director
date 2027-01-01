/** Made-up cards of two plays, and a time line with one after the plays of `BOTH`. */
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { LEFT_PLAY_OPTION } from '../src/styles/comparison-option.ts';
import type { OptionSpec } from '../src/styles/option-schema.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { scene, videoTrack } from './edit-fixtures.ts';
import { sideBySide } from './two-plays-fixtures.ts';

const COMPARE: OptionSpec = {
  key: 'compare',
  kind: 'enum',
  label: 'Compare',
  default: 'pp',
  choices: [
    { value: 'pp', label: 'PP' },
    { value: 'score', label: 'Score' },
  ],
};
const LINES: OptionSpec = { key: 'lines', kind: 'boolean', label: 'Lines', default: true };

const ofTwo = (name: string): StyleDefinition => ({
  id: `example:results.${name}`,
  type: 'results',
  name,
  needs: [],
  options: [COMPARE, LINES, LEFT_PLAY_OPTION],
  players: ['name', 'avatar', 'country'],
  plays: 2,
});

export const PAIR = ofTwo('pair');
export const OTHER_PAIR = ofTwo('other');
export const PAIR_STYLES = registryWithPacks(BUILTIN_STYLES, [PAIR, OTHER_PAIR]);

/** A results card of two plays. */
export const pairCard = (
  id: string,
  start: number,
  inPoint: number | null,
  options: SceneClip['options'] = {},
): SceneClip =>
  scene(id, start, 5000, {
    scene: 'results',
    styleId: PAIR.id,
    options: { compare: 'pp', lines: true, 'left-play': 'first', ...options },
    ...(inPoint === null ? {} : { replay: { inPoint } }),
  });

/** `sideBySide` with `cards` in place of its own. */
export function withCards(...cards: SceneClip[]): EditTimeline {
  const made = sideBySide();
  return {
    ...made,
    video: [
      ...made.video.filter(({ id }) => id !== 'cards'),
      ...cards.map((card, index) => videoTrack(`cards-${index + 1}`, [card])),
    ],
  };
}
