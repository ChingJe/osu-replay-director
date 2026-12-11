/**
 * What the checks of a theme with widely spaced letters share: the widest theme a person can set,
 * the letter spacing each built-in style was made for, and the themes the built-in layout presets
 * draw each style with.
 */
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextRule, Violation } from '../../../test-support/frame-text-boxes.ts';
import type { Tier } from '../../../test-support/look-allowlist.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import { STANDALONE_FIT_SPACING } from '../src/style-packs/builtin/shared.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { BUILTIN_THEMES, FONT_IDS, FONT_ROLES } from '../src/theme/theme.ts';
import type { ComponentTheme, FontId, FontRole } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import type { LookCase } from './look-cases.ts';
import { readsThemeSpacing, spacedStandalonePacks } from './set-pack-states.ts';

/** The theme with the letters spaced as far as a theme can and the labels in capitals. */
export function widest(theme: ComponentTheme): ComponentTheme {
  return { ...theme, text: { ...theme.text, letterSpacing: 0.5, uppercaseLabels: true } };
}

/** The look a pack's id ends with (`builtin:playerCard.arc` is `arc`), or null. */
const lookOf = (pack: string): string | null =>
  /\.(arc|block|hairline|arcade)$/.exec(pack)?.[1] ?? null;

/** The ids of the built-in styles that read the theme's letter spacing, found by what they read. */
export const SPACING_READERS: ReadonlySet<string> = new Set(
  BUILTIN_PACKS.filter((pack) => readsThemeSpacing(pack.manifest)).map((pack) => pack.manifest.id),
);

const STANDALONE = new Set(spacedStandalonePacks().map(({ manifest }) => manifest.id));

/**
 * The letter spacing, in em, a built-in style was made for (what its labels say in `fitSpacing`);
 * null for a style that does not read the theme's letter spacing (the thumbnails write their own,
 * the others are of a look that has no label that runs into anything).
 */
export function designSpacingOf(pack: string): number | null {
  if (STANDALONE.has(pack)) return STANDALONE_FIT_SPACING;
  const look = lookOf(pack);
  if (look === null || pack.startsWith('builtin:thumbnail.')) return null;
  const kind = pack.slice('builtin:'.length, pack.lastIndexOf('.'));
  const cards = ['playerCard', 'beatmapCard', 'results'];
  if (cards.includes(kind)) return CARD_LOOKS.find((tokens) => tokens.id === look)!.fitSpacing;
  return SETS.find((tokens) => tokens.id === look)!.fitSpacing;
}

/**
 * The themes the built-in layout presets draw each built-in style with, by the style's id and the
 * id of the theme's base: every element of the tracks, every card and the thumbnail of each preset.
 */
export function presetThemes(): Map<string, Map<string, Readonly<ComponentTheme>>> {
  const found = new Map<string, Map<string, Readonly<ComponentTheme>>>();
  const add = (styleId: string, theme: Readonly<ComponentTheme>): void => {
    const themes = found.get(styleId) ?? new Map<string, Readonly<ComponentTheme>>();
    themes.set(theme.baseId, theme);
    found.set(styleId, themes);
  };
  for (const preset of BUILTIN_LAYOUT_PRESETS) {
    if (preset.parts.tracks !== undefined) {
      for (const clip of savedElementClips(preset.parts.tracks)) add(clip.styleId, clip.theme);
    }
    for (const choices of Object.values(preset.parts.scenes ?? {})) {
      for (const choice of choices) add(choice.styleId, choice.theme);
    }
    if (preset.parts.thumb !== undefined) add(preset.parts.thumb.styleId, preset.parts.thumb.theme);
  }
  return found;
}

/** The six built-in themes, by their base ids. */
export const THEMES: ReadonlyMap<string, Readonly<ComponentTheme>> = new Map(
  Object.values(BUILTIN_THEMES).map((theme) => [theme.baseId, theme]),
);

/** The three fonts a theme has, one for each role. */
export type Fonts = Record<FontRole, FontId>;

/**
 * Every combination of fonts looked at, named: the theme's own, each role in each of the shipped
 * fonts with the other roles as they are, and the three roles in one font (21 in all).
 */
function fontCombinations(own: Fonts): [string, Fonts][] {
  const found: [string, Fonts][] = [['own', { ...own }]];
  for (const role of FONT_ROLES) {
    for (const font of FONT_IDS) found.push([`${role}=${font}`, { ...own, [role]: font }]);
  }
  for (const font of FONT_IDS) {
    found.push([`all=${font}`, { display: font, body: font, numbers: font }]);
  }
  return found;
}

/** `theme` in `fonts`, with its letters spaced by `spacing` em and its labels in capitals. */
export function spacedTheme(theme: ComponentTheme, fonts: Fonts, spacing: number): ComponentTheme {
  return {
    ...theme,
    fonts,
    text: { ...theme.text, letterSpacing: spacing, uppercaseLabels: true },
  };
}

/** What a group of cases is looked at in: which of them and in which theme. */
export interface SpacedGroup {
  /** Which cases of `lookCases` are in the group. */
  readonly filter: (found: LookCase) => boolean;
  /** The theme they are drawn in; null for each case's own theme. */
  readonly theme: Readonly<ComponentTheme> | null;
}

/** One problem of a pack: `pack | tier | rule | text | other text`. */
const problemKey = (found: LookCase, violation: Violation): string =>
  `${found.pack} | ${found.tier} | ${violation.rule} | ${violation.a} | ${violation.b ?? ''}`;

/** What the real widths of the fonts show in a group drawn at one spacing. */
interface Looked {
  readonly problems: Set<string>;
  /** The text each text of each case says, by `pack | state | id | n-th of that id`. */
  readonly texts: Map<string, string>;
  /** The texts made smaller for the spacing, with the share, by the same key. */
  readonly fitted: Map<string, number>;
}

function lookAt(
  group: SpacedGroup,
  fonts: Fonts,
  spacing: (pack: string) => number,
  dress: ((manifest: StylePackManifest) => StylePackManifest) | undefined,
  measuring: TextMeasurer,
): Looked {
  const cases = lookCases(
    (own, pack) => spacedTheme(group.theme ?? own, fonts, spacing(pack)),
    dress,
  ).filter(group.filter);
  const looked: Looked = { problems: new Set(), texts: new Map(), fitted: new Map() };
  for (const one of cases) {
    // Only a measurer that knows the fonts says where the glyphs are.
    const knowsFonts = measuring !== MEASURER && measuring !== PESSIMISTIC_MEASURER;
    const report = checkTextBoxes(
      one.frame(measuring, one.moments[0]!),
      one.box,
      knowsFonts ? measuring : null,
      one.request.theme.fonts,
    );
    for (const violation of report.violations) looked.problems.add(problemKey(one, violation));
    const seen = new Map<string, number>();
    for (const box of report.texts) {
      const id = box.id ?? box.text;
      const at = seen.get(id) ?? 0;
      seen.set(id, at + 1);
      const key = `${one.pack} | ${one.where} | ${id} | ${at}`;
      looked.texts.set(key, box.text);
      if (box.fitScale < 1) looked.fitted.set(key, box.fitScale);
    }
  }
  return looked;
}

/** What `extraAtWidest` found. */
export interface WidestFound {
  /** The problems the widest spacing has and the spacing a style was made for has not, by the combinations of fonts they are found in. */
  readonly extra: Map<string, string[]>;
  /** The smallest share a text is made smaller to, in the theme's own fonts and in any combination. */
  readonly smallestOwn: number;
  readonly smallestAny: number;
  /** How many texts were made smaller (counted once for each case and combination). */
  readonly fittedCount: number;
  /** The texts made smaller that say something else than at the spacing the style was made for. */
  readonly changedText: string[];
}

/**
 * A group drawn with the letters spaced by 0.5 em and the labels in capitals, and with the spacing
 * each style was made for (capitals too), in each of the 21 combinations of fonts (or `only` of
 * them, by name). `dress` changes the manifests the frames are drawn from.
 */
export function extraAtWidest(
  group: SpacedGroup,
  options: {
    readonly dress?: (manifest: StylePackManifest) => StylePackManifest;
    readonly only?: readonly string[];
    /** The measurers that look: the shipped fonts' own widths, and the two that do not know fonts (those in the theme's own fonts only). */
    readonly measurers?: readonly ('font' | 'fixed-width' | 'pessimistic')[];
  } = {},
): WidestFound {
  const own = group.theme ?? lookCases().find(group.filter)!.request.theme;
  const extra = new Map<string, string[]>();
  const changedText: string[] = [];
  let fittedCount = 0;
  let smallestOwn = 1;
  let smallestAny = 1;
  for (const [name, fonts] of fontCombinations(own.fonts)) {
    if (options.only !== undefined && !options.only.includes(name)) continue;
    for (const measurer of options.measurers ?? ['font']) {
      if (measurer !== 'font' && name !== 'own') continue;
      const measuring =
        measurer === 'font'
          ? fontMeasurer(fonts)
          : measurer === 'fixed-width'
            ? MEASURER
            : PESSIMISTIC_MEASURER;
      const base = lookAt(group, fonts, (pack) => designSpacingOf(pack)!, options.dress, measuring);
      const wide = lookAt(group, fonts, () => 0.5, options.dress, measuring);
      for (const key of wide.problems) {
        if (!base.problems.has(key)) extra.set(key, [...(extra.get(key) ?? []), name]);
      }
      for (const [key, scale] of wide.fitted) {
        fittedCount += 1;
        smallestAny = Math.min(smallestAny, scale);
        if (name === 'own') smallestOwn = Math.min(smallestOwn, scale);
        if (base.texts.get(key) !== wide.texts.get(key)) changedText.push(`${name}: ${key}`);
      }
    }
  }
  return { extra, smallestOwn, smallestAny, fittedCount, changedText };
}

/** A problem of the widest spacing that is let pass, with the reason. */
export interface SpacedException {
  readonly pack: string;
  readonly rule: TextRule;
  /** The id of the text, and of the other for a pair. */
  readonly a: string;
  readonly b?: string;
  readonly reason: string;
}

const exceptionKey = (entry: SpacedException, tier: Tier): string =>
  `${entry.pack} | ${tier} | ${entry.rule} | ${entry.a} | ${entry.b ?? ''}`;

/** The problems of `extra` that no exception lets pass. */
export function unexcused(
  extra: ReadonlyMap<string, unknown>,
  exceptions: readonly SpacedException[],
): string[] {
  const excused = new Set(
    exceptions.flatMap((e) => [exceptionKey(e, 'ordinary'), exceptionKey(e, 'extreme')]),
  );
  return [...extra.keys()].filter((key) => !excused.has(key));
}

/**
 * The cases of every style in each theme the built-in layout presets draw it with, the theme
 * made by `adapt` from that one (and the pack's id); a style no preset draws (the health avatar, the
 * standalone styles of no preset) is looked at in the theme its case has.
 */
export function presetCases(
  adapt: (theme: ComponentTheme, pack: string) => ComponentTheme,
): LookCase[] {
  const drawn = presetThemes();
  const found: LookCase[] = [];
  for (const [id, theme] of THEMES) {
    found.push(
      ...lookCases((_own, pack) => adapt(theme, pack)).filter(
        (one) => drawn.get(one.pack)?.has(id) === true,
      ),
    );
  }
  found.push(...lookCases(adapt).filter((one) => !drawn.has(one.pack)));
  return found;
}

/** A node of a style that says `fitSpacing`: its id and what it says. */
export interface FittingNode {
  readonly id: string;
  readonly fitSpacing: unknown;
}

/** The nodes under `node` (a manifest's `root`) that say `fitSpacing`. */
export function fittingNodes(node: unknown, found: FittingNode[] = []): FittingNode[] {
  if (Array.isArray(node)) {
    for (const entry of node) fittingNodes(entry, found);
  } else if (typeof node === 'object' && node !== null) {
    const record = node as Record<string, unknown>;
    if ('fitSpacing' in record) {
      found.push({ id: String(record.id), fitSpacing: record.fitSpacing });
    }
    for (const value of Object.values(record)) fittingNodes(value, found);
  }
  return found;
}

/** `node` with every `fitSpacing` taken out (a manifest or any part of one). */
export function withoutFitSpacing(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutFitSpacing);
  if (typeof node !== 'object' || node === null) return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => key !== 'fitSpacing')
      .map(([key, value]) => [key, withoutFitSpacing(value)]),
  );
}
