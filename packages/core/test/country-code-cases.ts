/**
 * Every frame the built-in styles that write a country are looked at in: each state of the frame
 * snapshots, with the options at their defaults and with each of the others changed once.
 */
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { countryValues } from '../src/style-packs/run/flags.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest, StyleParam } from '../src/style-packs/types.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import { BUILTIN_THEMES, CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import { cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { PACK_STATES, appliesTo, frameIn, withinRange } from './set-pack-states.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';

/** The option that says how the country is written; it is not one of the options changed here. */
const COUNTRY_AS_KEY = 'countryAs';

/** A country every look has a flag for; the states of the cases are all drawn with it. */
const CODE = 'FI';

const WRITES_COUNTRY = /(?:player|token)\.country(?:\.text)?(?![A-Za-z.])/u;

export const COUNTRY_STYLES: readonly StylePackManifest[] = BUILTIN_PACKS.map(
  (pack) => pack.manifest,
).filter((manifest) => WRITES_COUNTRY.test(JSON.stringify(manifest)));

export function themeOf(manifest: StylePackManifest): Readonly<ComponentTheme> {
  const look = lookOfPack(manifest.id);
  return look === null ? CLASSIC_THEME : BUILTIN_THEMES[themeIdOfLook(look)];
}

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

export interface CountryCase {
  readonly name: string;
  readonly frame: () => FrameNode[];
}

/** The frames of `manifest`; `asWritten` is what the option that writes the country is set to. */
export function countryCases(manifest: StylePackManifest, asWritten: string): CountryCase[] {
  const params = manifest.params ?? [];
  const written = params.some((param) => param.key === COUNTRY_AS_KEY)
    ? { [COUNTRY_AS_KEY]: asWritten }
    : {};
  const options = [
    {},
    ...params
      .filter((param) => param.key !== COUNTRY_AS_KEY && param.key !== 'exit')
      .flatMap((param) => changes(param).map((value) => ({ [param.key]: value }))),
  ] as Record<string, boolean | number | string>[];
  const own = themeOf(manifest);
  // A colour option has one change: the accent of the theme.
  const themes = [own, { ...own, accent: '#ffd200' }];
  return themes.flatMap((theme, at) =>
    (at === 0 ? options : [{}]).flatMap((changed) =>
      framesWith(manifest, theme, { ...changed, ...written }).map(({ name, frame }) => ({
        name: `${name} | ${theme.accent} | ${JSON.stringify(changed)}`,
        frame,
      })),
    ),
  );
}

/** The frames of every state of `manifest`, a state that has a country being given `code`. */
export function framesWith(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  params: Record<string, boolean | number | string>,
  code: string = CODE,
): CountryCase[] {
  const measurers = [
    ['fixed', undefined],
    ['fonts', fontMeasurer(theme.fonts)],
  ] as const;
  return measurers.flatMap(([measured, measurer]): CountryCase[] => {
    if (manifest.type === 'thumbnail') {
      return thumbnailStates().map((state) => {
        const country = state.facts.values.country;
        const values =
          country === undefined || country === ''
            ? state.facts.values
            : { ...state.facts.values, country: code };
        return {
          name: `${state.name} | ${measured}`,
          frame: () =>
            thumbnailFrame(
              manifest,
              params,
              { ...state.facts, values },
              state.images ?? {},
              {},
              measurer,
              null,
              theme,
            ),
        };
      });
    }
    if (manifest.scene !== undefined) {
      return statesOf(manifest).map((state) => {
        const { online } = state.data.player;
        const player =
          online === null || online.countryCode === null
            ? state.data.player
            : { ...state.data.player, online: { ...online, countryCode: code } };
        return {
          name: `${state.name} | ${measured}`,
          frame: () =>
            cardFrame(
              manifest,
              { ...state.data, player },
              { ...state.options, ...params } as Record<string, boolean | string>,
              timeOf(state, manifest),
              theme,
              measurer,
            ),
        };
      });
    }
    return PACK_STATES.filter((state) => appliesTo(manifest, state)).map((asked) => {
      const state = withinRange(manifest, asked);
      // A state without the website has no country; the others are drawn with one that has a flag.
      const known = state.values?.['player.country'] !== null;
      const values = { ...state.values, ...(known ? countryValues(code) : {}) };
      const drawn = {
        ...state,
        values,
        params: { ...state.params, ...params },
        ...(measurer === undefined ? {} : { measurer }),
      };
      return {
        name: `${state.name} | ${measured}`,
        frame: () => frameIn(manifest, drawn as typeof state, theme),
      };
    });
  });
}
