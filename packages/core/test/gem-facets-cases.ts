/**
 * Every frame the built-in styles with `Gem facets` are looked at in: each state of the frame
 * snapshots, with the options at their defaults and with each of the others changed once.
 */
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { StylePackManifest, StyleParam } from '../src/style-packs/types.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

export const GEM_KEY = 'gemFacets';

export const GEM_STYLE_IDS = [
  'builtin:pp.facet',
  'builtin:pp.facet-vertical',
  'builtin:leaderboard.facet',
  'builtin:leaderboard.facet-chase',
  'builtin:leaderboard.facet-vertical',
  'builtin:results.facet',
  'builtin:results.facet-vertical',
] as const;

const THEME = BUILTIN_THEMES.facet;
const REAL_FONTS = fontMeasurer(THEME.fonts);

export const packOf = (id: string): StylePackManifest =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;

/** A value of `param` that is not its default, or null where the option has no other to draw. */
function changes(param: StyleParam): (boolean | number | string)[] {
  switch (param.kind) {
    case 'boolean':
      return [!param.default];
    case 'number':
      return [param.default === param.max ? param.min : param.max];
    case 'enum':
      return param.choices.map((choice) => choice.value).filter((value) => value !== param.default);
    default:
      return [];
  }
}

export interface GemCase {
  readonly name: string;
  readonly frame: () => FrameNode[];
}

/**
 * The frames of `manifest` with `Gem facets` set to `gem`. A colour option has one change: the
 * accent of the theme.
 */
export function gemCases(manifest: StylePackManifest, gem: boolean): GemCase[] {
  const options = [
    {},
    ...(manifest.params ?? [])
      .filter((param) => param.key !== GEM_KEY)
      .flatMap((param) => changes(param).map((value) => ({ [param.key]: value }))),
  ] as Record<string, boolean | number | string>[];
  const accents = [THEME, { ...THEME, accent: '#ffd200' }];
  return accents.flatMap((theme, at) =>
    (at === 0 ? options : [{}]).flatMap((changed) => {
      const named = `${theme.accent} ${JSON.stringify(changed)}`;
      const params = { ...changed, [GEM_KEY]: gem };
      if (manifest.scene !== undefined) {
        return statesOf(manifest).map((state): GemCase => ({
          name: `${state.name} | ${named}`,
          frame: () =>
            cardFrame(
              manifest,
              state.data,
              { ...state.options, ...params } as Record<string, boolean | string>,
              timeOf(state, manifest),
              theme,
              undefined,
              null,
              [],
              { 'scene.finalTag': true },
            ),
        }));
      }
      const measurers: readonly (readonly [string, TextMeasurer | undefined])[] = [
        ['fixed', undefined],
        ['fonts', REAL_FONTS],
        ['pessimistic', PESSIMISTIC_MEASURER],
      ];
      return PACK_STATES.filter((state) => appliesTo(manifest, state)).flatMap((state) =>
        measurers.map(([measured, measurer]): GemCase => {
          const drawn = {
            ...state,
            params: { ...state.params, ...params },
            ...(measurer === undefined ? {} : { measurer }),
          };
          return {
            name: `${state.name} | ${measured} | ${named}`,
            frame: () => frameIn(manifest, drawn as typeof state, theme),
          };
        }),
      );
    }),
  );
}
