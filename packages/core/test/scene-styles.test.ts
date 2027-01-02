import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_QUERY, boardQueryToOptions } from '../src/widgets/board-query.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import type { SceneChoice } from '../src/style-packs/scene-styles.ts';
import type { StyleRegistry } from '../src/styles/registry.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import {
  builtinSceneChoice,
  builtinSceneChoices,
  resolveSceneLooks,
} from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { createStyleRegistry, registryWithPacks } from '../src/styles/registry.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { PAIR_CARD_LOOKS, VERTICAL_LOOKS } from './vertical-fixtures.ts';

describe('scene styles', () => {
  it('give every built-in scene style its card: a built-in style pack of that scene', () => {
    for (const kind of SCENE_KINDS) {
      const styles = BUILTIN_STYLES.stylesOf(kind);
      expect(styles.length).toBeGreaterThan(0);
      for (const style of styles) {
        const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === style.id);
        expect(pack, style.id).toBeDefined();
        expect(pack!.manifest.type).toBe(kind);
        expect(pack!.manifest.scene, style.id).toBeDefined();
        expect(builtinSceneChoice(kind, style.id)).toEqual({
          styleId: style.id,
          options: Object.fromEntries(style.options.map((option) => [option.key, option.default])),
          theme: CLASSIC_THEME,
        });
      }
    }
    expect(() => builtinSceneChoice('results', 'builtin:playerCard.block')).toThrow(RangeError);
  });

  it('keep their ids and options, which projects, presets and layout presets store', () => {
    const looks = LOOK_IDS;
    expect(SCENE_KINDS.flatMap((kind) => BUILTIN_STYLES.stylesOf(kind).map((s) => s.id))).toEqual(
      ['playerCard', 'beatmapCard', 'results'].flatMap((kind) => [
        ...looks.map((look) => `builtin:${kind}.${look}`),
        ...(kind === 'playerCard'
          ? []
          : [
              ...VERTICAL_LOOKS.map((look) => `builtin:${kind}.${look}-vertical`),
              ...PAIR_CARD_LOOKS.flatMap((look) => [
                `builtin:${kind}.${look}-pair`,
                `builtin:${kind}.${look}-pair-vertical`,
              ]),
            ]),
      ]),
    );
    const options = (id: string): string[] =>
      BUILTIN_STYLES.get(id)!.options.map((o) => `${o.key}=${String(o.default)}`);
    // The way out a new card takes, of its look's own.
    const exit = {
      arc: 'rewind',
      block: 'blockByBlock',
      hairline: 'drawBack',
      arcade: 'split',
      riso: 'misprint',
      visor: 'bracketsClose',
      facet: 'split',
    };
    for (const look of looks) {
      expect(options(`builtin:playerCard.${look}`)).toEqual([
        'accent=accent',
        'showMods=true',
        `countryAs=${look === 'hairline' ? 'code' : 'flag'}`,
        'cover=true',
        'badges=true',
        'playCount=true',
        'facts=true',
        `exit=${exit[look]}`,
      ]);
      expect(options(`builtin:beatmapCard.${look}`)).toEqual([
        'accent=accent',
        'showMods=true',
        'chart=true',
        'facts=true',
        `exit=${exit[look]}`,
      ]);
      expect(options(`builtin:results.${look}`)).toEqual([
        'accent=accent',
        'showMods=true',
        ...(look === 'facet' ? ['gemFacets=true'] : []),
        'topPlays=true',
        'ppSource=true',
        'credit=true',
        `exit=${exit[look]}`,
        // The board the card ranks the play among (see board-query.test.ts).
        'order=pp',
        'boardSize=100',
        'modsMode=global',
        'modsCombos=',
        'modsHd=true',
        'modsSd=true',
        'modsPf=true',
      ]);
    }
  });
});

/** `resolveSceneLooks` of one look for each kind (the choices given), with the first look of each in `scenes`. */
function resolveFirst(
  choices: Record<SceneKind, SceneChoice>,
  registry: StyleRegistry,
): {
  scenes: Record<SceneKind, SceneChoice>;
  warnings: ReturnType<typeof resolveSceneLooks>['warnings'];
} {
  const made = resolveSceneLooks(
    Object.fromEntries(SCENE_KINDS.map((kind) => [kind, [choices[kind]]])) as never,
    registry,
    'horizontal',
  );
  return {
    scenes: Object.fromEntries(SCENE_KINDS.map((kind) => [kind, made.scenes[kind][0]])) as never,
    warnings: made.warnings,
  };
}

describe('resolveSceneLooks', () => {
  it('resolves every look of every kind, in order, with a warning for each that falls back', () => {
    const { scenes, warnings } = resolveSceneLooks(
      {
        playerCard: [builtinSceneChoices().playerCard],
        beatmapCard: [builtinSceneChoices().beatmapCard],
        results: [
          { styleId: 'builtin:results.block', options: {}, theme: CLASSIC_THEME },
          { styleId: 'builtin:results.poster', options: {}, theme: CLASSIC_THEME },
          {
            styleId: 'builtin:results.hairline',
            options: { topPlays: false },
            theme: CLASSIC_THEME,
          },
        ],
      },
      BUILTIN_STYLES,
      'horizontal',
    );
    expect(scenes.results.map((look) => look.styleId)).toEqual([
      'builtin:results.block',
      'builtin:results.arc',
      'builtin:results.hairline',
    ]);
    expect(warnings.map((warning) => [warning.scene, warning.style.problem])).toEqual([
      ['results', 'unknown'],
    ]);
  });

  it('gives each scene its style and complete options, falling back where it must', () => {
    const choices = builtinSceneChoices();
    // The default cards are the Arc ones, every option at its default.
    expect(choices.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: {
        accent: 'accent',
        showMods: true,
        countryAs: 'flag',
        cover: true,
        badges: true,
        playCount: true,
        facts: true,
        exit: 'rewind',
      },
      theme: CLASSIC_THEME,
    });
    const { scenes, warnings } = resolveFirst(
      {
        ...choices,
        results: {
          styleId: 'builtin:results.poster',
          options: { big: true },
          theme: CLASSIC_THEME,
        },
        // A style of another scene.
        beatmapCard: { styleId: 'builtin:playerCard.block', options: {}, theme: CLASSIC_THEME },
      },
      BUILTIN_STYLES,
    );
    expect(scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: {
        accent: 'accent',
        showMods: true,
        countryAs: 'flag',
        cover: true,
        badges: true,
        playCount: true,
        facts: true,
        exit: 'rewind',
      },
      theme: CLASSIC_THEME,
    });
    expect(scenes.results).toEqual(builtinSceneChoice('results', 'builtin:results.arc'));
    expect(scenes.beatmapCard.styleId).toBe('builtin:beatmapCard.arc');
    expect(warnings.map((warning) => [warning.scene, warning.style.problem])).toEqual([
      ['beatmapCard', 'wrongType'],
      ['results', 'unknown'],
    ]);
  });

  it('completes the options of a style and drops those it does not have', () => {
    const { scenes, warnings } = resolveFirst(
      {
        ...builtinSceneChoices(),
        results: {
          styleId: 'builtin:results.block',
          options: { topPlays: false, extra: 1 },
          theme: CLASSIC_THEME,
        },
      },
      BUILTIN_STYLES,
    );
    // What the card did not store is the style's default (the upgrade of an old project writes
    // what such a card drew into it).
    expect(scenes.results.options).toEqual({
      accent: 'accent',
      showMods: true,
      topPlays: false,
      ppSource: true,
      credit: true,
      ...boardQueryToOptions(DEFAULT_BOARD_QUERY),
      exit: 'blockByBlock',
    });
    expect(warnings).toEqual([]);
  });

  it('keeps a scene in an installed pack with its options completed, and falls back for a pack of another scene or one that is gone', () => {
    const checked = (kind: 'playerCard' | 'results') => {
      const result = validateStylePack(JSON.parse(JSON.stringify(scenePackManifest(kind))), [
        'style.json',
      ]);
      if (!result.ok) throw new Error('the pack is not sound');
      return packStyleDefinition(result.pack.manifest, result.pack.needs, 'e'.repeat(64));
    };
    const registry = registryWithPacks(BUILTIN_STYLES, [checked('playerCard'), checked('results')]);
    const choices = {
      ...builtinSceneChoices(),
      playerCard: {
        styleId: 'example:playerCard.plain',
        options: { bar: false, extra: 1 },
        theme: CLASSIC_THEME,
      },
    };
    const kept = resolveFirst(choices, registry);
    expect(kept.warnings).toEqual([]);
    expect(kept.scenes.playerCard).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: false, colour: '#ff5050', size: 96 },
      theme: CLASSIC_THEME,
    });
    // A pack of the results is not a player card's style.
    const wrong = resolveFirst(
      {
        ...choices,
        playerCard: { styleId: 'example:results.plain', options: {}, theme: CLASSIC_THEME },
      },
      registry,
    );
    expect(wrong.scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: {
        accent: 'accent',
        showMods: true,
        countryAs: 'flag',
        cover: true,
        badges: true,
        playCount: true,
        facts: true,
        exit: 'rewind',
      },
      theme: CLASSIC_THEME,
    });
    expect(wrong.warnings.map((w) => [w.scene, w.style.problem, w.style.fallback])).toEqual([
      ['playerCard', 'wrongType', 'builtin:playerCard.arc'],
    ]);
    // The pack is not installed (any more): the scene's default, with its options at their defaults.
    const gone = resolveFirst(choices, BUILTIN_STYLES);
    expect(gone.scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: {
        accent: 'accent',
        showMods: true,
        countryAs: 'flag',
        cover: true,
        badges: true,
        playCount: true,
        facts: true,
        exit: 'rewind',
      },
      theme: CLASSIC_THEME,
    });
    expect(gone.warnings.map((w) => [w.scene, w.style.problem, w.style.styleId])).toEqual([
      ['playerCard', 'unknown', 'example:playerCard.plain'],
    ]);
  });

  it('starts the options of a fallback style from its own defaults, not from the scene’s lost style', () => {
    // A registry whose default card has an option of its own, as a card in a pack has.
    const registry = createStyleRegistry([
      ...BUILTIN_STYLES.styles.filter((style) => style.id !== 'builtin:playerCard.arc'),
      {
        id: 'builtin:playerCard.arc',
        type: 'playerCard',
        name: 'Arc',
        options: [{ key: 'bar', kind: 'boolean', label: 'Bar', default: true }],
        needs: [],
      },
    ]);
    const lost = {
      ...builtinSceneChoices(),
      playerCard: {
        styleId: 'example:playerCard.gone',
        options: { bar: false },
        theme: CLASSIC_THEME,
      },
    };
    expect(resolveFirst(lost, registry).scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: { bar: true },
      theme: CLASSIC_THEME,
    });
    // The same option kept when the style is the scene's own.
    const own = {
      ...lost,
      playerCard: {
        styleId: 'builtin:playerCard.arc',
        options: { bar: false },
        theme: CLASSIC_THEME,
      },
    };
    expect(resolveFirst(own, registry).scenes.playerCard.options).toEqual({ bar: false });
  });
});
