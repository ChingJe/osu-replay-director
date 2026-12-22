/**
 * A made-up style pack of a card (made in code; nothing of anyone else's), for the tests of
 * installing, choosing, removing and drawing a pack of a scene. It shows the player's name as a
 * big text with a bar under it; the bar's colour and whether it shows are the pack's options.
 */
import type { SceneKind } from '../packages/core/src/index.ts';
import { stylePackZip } from './style-packs.ts';
import type { Manifest } from './style-packs.ts';

/** What of the pack a test varies. */
export interface ScenePackOptions {
  /** The pack's name part: the id is `example:<kind>.<name>`; `plain` by default. */
  name?: string;
  version?: string;
  /** Natural length, ms: 4000 by default. */
  natural?: number;
  /** When the entrance is done, ms: the bar's animation ends there. 1000 by default. */
  settle?: number;
  /** The card's own entrance and exit, ms: the defaults when not given. */
  in?: number;
  out?: number;
  /** The background clip's start, `{ blur, dim, colour }`: the pack says nothing by default. */
  background?: { blur: number; dim: number; colour: string };
  /**
   * Adds an `asset` option, `picture` (a file of the library, none by default), shown as a
   * 400 × 225 picture above the name.
   */
  picture?: boolean;
  /** Shows the player's cover (`player.cover`) as a 400 × 225 picture beside the name's top. */
  cover?: boolean;
  /** Shows the player's total pp with the play (`online.totalPp`) as a text under the bar. */
  gain?: boolean;
  /**
   * Lists the first five best scores under the bar, each as its beatmap and its difficulty
   * (`item.title`, `item.version`): a card that draws the difficulty of a best score.
   */
  topPlays?: boolean;
  /** Writes the score of the play (`play.score.text`) above the name. */
  score?: boolean;
}

/** The `style.json` of the pack for the scene `kind`. */
export function scenePackManifest(kind: SceneKind, options: ScenePackOptions = {}): Manifest {
  const { name = 'plain', version = '1.0.0', natural = 4000, settle = 1000, background } = options;
  return {
    format: 'osu-replay-director/style',
    // Lists of values are of the second version of the format.
    formatVersion: options.topPlays === true ? 2 : 1,
    id: `example:${kind}.${name}`,
    type: kind,
    name: `Plain ${name}`,
    version,
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: {
      natural,
      settle,
      ...(options.in === undefined ? {} : { in: options.in }),
      ...(options.out === undefined ? {} : { out: options.out }),
      ...(background === undefined ? {} : { background }),
    },
    params: [
      { key: 'bar', kind: 'boolean', label: 'Bar', default: true },
      { key: 'colour', kind: 'colour', label: 'Bar colour', default: '#ff5050' },
      {
        key: 'size',
        kind: 'number',
        label: 'Text size',
        default: 96,
        min: 32,
        max: 160,
        step: 4,
        unit: 'px',
      },
      ...(options.picture === true
        ? [
            {
              key: 'picture',
              kind: 'asset',
              label: 'Picture',
              default: '',
              types: ['png', 'jpeg', 'webp', 'gif'],
            },
          ]
        : []),
    ],
    keyframes: {
      grow: { '0%': { scale: [0, 1] }, '100%': { scale: [1, 1] } },
    },
    root: [
      ...(options.cover === true
        ? [
            {
              type: 'image',
              id: 'cover',
              src: 'player.cover',
              x: 760,
              y: 700,
              width: 400,
              height: 225,
            },
          ]
        : []),
      ...(options.picture === true
        ? [
            {
              type: 'image',
              id: 'picture',
              src: 'var(--picture)',
              x: 760,
              y: 180,
              width: 400,
              height: 225,
            },
          ]
        : []),
      {
        type: 'text',
        id: 'name',
        text: '{player.name}',
        x: 960,
        y: 440,
        size: 'var(--size)',
        colour: '#ffffff',
        align: 'center',
      },
      ...(options.score === true
        ? [
            {
              type: 'text',
              id: 'score',
              text: '{play.score.text}',
              x: 960,
              y: 300,
              size: 96,
              colour: '#ffffff',
              align: 'center',
            },
          ]
        : []),
      ...(options.gain === true
        ? [
            {
              type: 'text',
              id: 'gain',
              text: '{online.totalPp}',
              x: 960,
              y: 760,
              size: 64,
              colour: '#ffffff',
              align: 'center',
            },
          ]
        : []),
      ...(options.topPlays === true
        ? [
            {
              type: 'repeat',
              id: 'best',
              each: 'slice(online.topPlays, 0, 5)',
              max: 5,
              x: 560,
              y: 680,
              width: 800,
              height: 300,
              item: {
                type: 'text',
                id: 'best-score',
                text: '{item.title} [{item.version}]',
                x: 0,
                y: 'index * 56',
                size: 40,
                colour: '#ffffff',
              },
            },
          ]
        : []),
      {
        type: 'rect',
        id: 'bar',
        visible: 'var(--bar)',
        x: 560,
        y: 600,
        width: 800,
        height: 40,
        fill: 'var(--colour)',
        animations: [{ keyframes: 'grow', on: 'scene.enter', duration: settle, easing: 'linear' }],
      },
    ],
  };
}

/** The `.ordstyle` file of {@link scenePackManifest}. */
export function scenePackFile(kind: SceneKind, options: ScenePackOptions = {}): Buffer {
  return stylePackZip(scenePackManifest(kind, options));
}
