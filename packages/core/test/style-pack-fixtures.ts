import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HEALTH_AVATAR } from '../src/style-packs/builtin/health-avatar.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';

/**
 * The example packs of the format, by name: `health-avatar` is the application's own health bar
 * with the avatar (the one source of it), `combo-pop`, `hit-error-game` and `follow-board` (a
 * leaderboard that follows the play) are files of the fixtures.
 */
export function examplePack(name: string): StylePackManifest {
  if (name === 'health-avatar') return structuredClone(HEALTH_AVATAR);
  const file = fileURLToPath(new URL(`fixtures/style-packs/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(file, 'utf8')) as StylePackManifest;
}

export const EXAMPLE_PACKS = [
  'health-avatar',
  'combo-pop',
  'hit-error-game',
  'follow-board',
] as const;

/** The names of the files a pack is made of, as an archive would hold them. */
export const filesOfPack = ({ assets = {}, fonts = {} }: StylePackManifest): string[] => [
  'style.json',
  ...[...Object.values(assets), ...Object.values(fonts)].map(({ file }) => file),
];

/** The smallest sound pack: a text element showing the score. */
export function minimalPack(): Record<string, unknown> {
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'test:score.plain',
    type: 'score',
    name: 'Plain score',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 300, height: 80, resize: 'scale' },
    place: { x: 10, y: 10 },
    root: [{ type: 'text', text: '{thousands(score)}', x: 0, y: 40, size: 40 }],
  };
}

/**
 * A leaderboard pack that follows the play: a window of `rows` rows of 44 px onto the whole list,
 * with a break (a text of three dots) between the last known score and a play of unknown place.
 * The rows are texts at the place `follow.rows` gives them, faded as it says.
 */
export function followPack(): Record<string, unknown> {
  return {
    ...minimalPack(),
    formatVersion: 2,
    id: 'test:leaderboard.follow',
    type: 'leaderboard',
    name: 'Follow board',
    box: { width: 320, height: 640, resize: 'scale' },
    follow: {
      rows: 'var(--rows)',
      anchor: 'var(--anchor)',
      duration: 'var(--scrollTime)',
      places: 4,
      stretch: 3,
    },
    params: [
      { key: 'rows', kind: 'number', label: 'Rows', default: 8, min: 1, max: 14, step: 1 },
      {
        key: 'anchor',
        kind: 'enum',
        label: 'Player position',
        default: 'bottom',
        choices: [
          { value: 'bottom', label: 'Bottom' },
          { value: 'second', label: '2nd from bottom' },
          { value: 'middle', label: 'Middle' },
        ],
      },
      {
        key: 'scrollTime',
        kind: 'number',
        label: 'Scroll time',
        default: 300,
        min: 0,
        max: 1000,
        step: 50,
        unit: 'ms',
      },
    ],
    root: [
      {
        type: 'group',
        id: 'window',
        width: 'box.width',
        height: 'follow.height * 44',
        clip: true,
        children: [
          {
            type: 'text',
            id: 'gap',
            text: '⋮',
            x: 27,
            y: 'follow.gap.slot * 44 + 22',
            opacity: 'follow.gap.opacity',
            align: 'center',
            valign: 'middle',
          },
          {
            type: 'repeat',
            id: 'rows',
            each: 'follow.rows',
            max: 16,
            item: {
              type: 'text',
              text: '{item.rank.text} {item.name}',
              y: 'item.slot * 44',
              opacity: 'item.fade',
            },
          },
        ],
      },
    ],
  };
}
