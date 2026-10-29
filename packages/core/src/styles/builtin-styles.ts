/**
 * The application's own styles (namespace `builtin`). These are the looks the renderer draws
 * today: the skin's HUD (`*.skin`), the application's widgets (`*.classic`) and the scene cards.
 * Styles added later (a key overlay with trails, leaderboard cards, a map info bar…) are listed
 * here when their renderer is; until then layouts and presets may already name them and fall
 * back to their type's default (see `resolveStyle`).
 */

import type { ElementType, StyledType } from './element-types.ts';
import type { OptionSchema } from './option-schema.ts';
import { createStyleRegistry } from './registry.ts';
import type { StyleDefinition, StyleNeed } from './registry.ts';

function style(
  type: StyledType,
  name: string,
  label: string,
  needs: readonly StyleNeed[] = [],
  options: OptionSchema = [],
): StyleDefinition {
  return { id: `builtin:${type}.${name}`, type, name: label, options, needs };
}

/** The skin's own look of a HUD element (its images and fonts, at the skin's place). */
function skin(type: ElementType, label: string, needs: readonly StyleNeed[] = []): StyleDefinition {
  return style(type, 'skin', label, ['skin', ...needs]);
}

const DEFINITIONS: readonly StyleDefinition[] = [
  style('playfield', 'stable', 'Stable', ['skin', 'hits']),
  skin('score', 'Skin digits'),
  style('score', 'classic', 'Classic'),
  skin('accuracy', 'Skin digits'),
  style('accuracy', 'classic', 'Classic'),
  skin('combo', 'Skin digits', ['hits']),
  style('combo', 'classic', 'Classic', ['hits']),
  skin('progress', 'Skin pie'),
  style('progress', 'classic', 'Classic'),
  skin('health', 'Skin bar'),
  style('health', 'classic', 'Classic'),
  skin('keys', 'Skin keys', ['keys']),
  style(
    'keys',
    'classic',
    'Classic',
    ['keys'],
    [{ key: 'counts', kind: 'boolean', label: 'Show counts', default: true }],
  ),
  skin('skip', 'Skin button'),
  style('countdown', 'classic', 'Classic'),
  style(
    'hitError',
    'classic',
    'Bar',
    ['hits'],
    [{ key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true }],
  ),
  style('judgements', 'classic', 'Classic', ['hits']),
  style(
    'pp',
    'classic',
    'Classic',
    ['performance'],
    [{ key: 'showFc', kind: 'boolean', label: 'Show FC pp', default: true }],
  ),
  style('stars', 'classic', 'Classic', ['performance']),
  style('bpm', 'classic', 'Classic'),
  style('strainGraph', 'classic', 'Classic', ['performance']),
  style(
    'leaderboard',
    'classic',
    'Classic',
    ['online', 'performance'],
    [
      {
        key: 'rows',
        kind: 'number',
        label: 'Rows',
        // As the leaderboard widget draws them (`LEADERBOARD_ROWS` of the renderer).
        default: 5,
        min: 3,
        max: 10,
        step: 1,
      },
      {
        key: 'order',
        kind: 'enum',
        label: 'Sort by',
        default: 'pp',
        choices: [
          { value: 'pp', label: 'pp' },
          { value: 'score', label: 'Score' },
        ],
      },
    ],
  ),
  style('playerInfo', 'classic', 'Classic', ['online']),
  style('playerCard', 'centred', 'Centred', ['online']),
  style('playerCard', 'left', 'Left-aligned', ['online']),
  style('beatmapCard', 'centred', 'Centred', ['performance', 'online']),
  style('beatmapCard', 'left', 'Left-aligned', ['performance', 'online']),
  style('results', 'classic', 'Top plays', ['performance', 'online']),
  style('failCard', 'failed', 'FAILED card'),
  style('failCard', 'partial', 'Partial result', ['performance']),
];

/** The registry of the application's own styles. */
export const BUILTIN_STYLES = createStyleRegistry(DEFINITIONS);
