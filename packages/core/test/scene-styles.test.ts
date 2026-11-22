import { describe, expect, it } from 'vitest';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { BUILTIN_PACKS } from '../src/style-pack/builtin/index.ts';
import { builtinSceneTemplate } from '../../../test-support/scene-templates.ts';
import {
  builtinSceneChoice,
  builtinSceneChoices,
  resolveSceneLooks,
  sceneStyleTemplate,
} from '../src/scenes/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-pack/pack-style.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';
import { createStyleRegistry, registryWithPacks } from '../src/styles/registry.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';

describe('scene styles', () => {
  it('give every built-in scene style its card: a template or a built-in style pack', () => {
    for (const kind of SCENE_KINDS) {
      const styles = BUILTIN_STYLES.stylesOf(kind);
      expect(styles.length).toBeGreaterThan(0);
      for (const style of styles) {
        const template = sceneStyleTemplate(style.id);
        const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === style.id);
        // A card is drawn from one or the other, never both.
        expect(template === null, style.id).toBe(pack !== undefined);
        expect(builtinSceneChoice(kind, style.id)).toEqual({
          styleId: style.id,
          options: Object.fromEntries(style.options.map((option) => [option.key, option.default])),
        });
        const switches = style.options.filter((o) => o.kind === 'boolean').map((o) => o.key);
        if (template !== null) {
          expect(template.kind).toBe(kind);
          // Every switch a template's elements name is a switch of its style.
          for (const element of template.elements) {
            if (element.option !== undefined) expect(switches, style.id).toContain(element.option);
          }
          // And every option of a scene style is used by its template.
          for (const key of switches) {
            expect(
              template.elements.some((e) => e.option === key),
              `${style.id} ${key}`,
            ).toBe(true);
          }
        } else {
          expect(pack!.manifest.type).toBe(kind);
          expect(pack!.manifest.scene, style.id).toBeDefined();
        }
      }
    }
    expect(sceneStyleTemplate('builtin:results.poster')).toBeNull();
    expect(() => builtinSceneChoice('results', 'builtin:playerCard.compact')).toThrow(RangeError);
  });

  it('have no panel of the player’s rank in the results of either built-in style', () => {
    // The rank the website gives is the current one, not the one the play had when it was made.
    for (const id of ['builtin:results.classic', 'builtin:results.showcase']) {
      const elements = sceneStyleTemplate(id)!.elements;
      expect(
        elements.filter((e) => e.id.startsWith('total-pp')).map((e) => e.id),
        id,
      ).toEqual([]);
      expect(
        elements.filter((e) => e.text === 'Player rank'),
        id,
      ).toEqual([]);
      expect(elements.map((e) => e.text ?? '').join(' '), id).not.toContain('{online.totalPp}');
      // The map leaderboard stays.
      expect(
        elements.some((e) => e.type === 'leaderboardPlace'),
        id,
      ).toBe(true);
    }
  });

  it('keep their ids, which projects, presets and layout presets store', () => {
    expect(SCENE_KINDS.flatMap((kind) => BUILTIN_STYLES.stylesOf(kind).map((s) => s.id))).toEqual([
      'builtin:playerCard.arc',
      'builtin:playerCard.block',
      'builtin:playerCard.hairline',
      'builtin:playerCard.arcade',
      'builtin:playerCard.classic',
      'builtin:playerCard.compact',
      'builtin:beatmapCard.arc',
      'builtin:beatmapCard.block',
      'builtin:beatmapCard.hairline',
      'builtin:beatmapCard.arcade',
      'builtin:beatmapCard.classic',
      'builtin:beatmapCard.compact',
      'builtin:results.classic',
      'builtin:results.showcase',
      'builtin:results.arc',
      'builtin:results.block',
      'builtin:results.hairline',
      'builtin:results.arcade',
    ]);
    expect(
      Object.fromEntries(
        BUILTIN_STYLES.styles
          .filter((style) => (SCENE_KINDS as readonly string[]).includes(style.type))
          .filter((style) => style.options.length > 0)
          .map((style) => [style.id, style.options.map((o) => `${o.key}=${String(o.default)}`)]),
      ),
    ).toEqual({
      'builtin:playerCard.arc': [
        'accent=accent',
        'cover=true',
        'badges=true',
        'playCount=true',
        'facts=true',
      ],
      'builtin:playerCard.block': [
        'accent=accent',
        'cover=true',
        'badges=true',
        'playCount=true',
        'facts=true',
      ],
      'builtin:playerCard.hairline': [
        'accent=accent',
        'cover=true',
        'badges=true',
        'playCount=true',
        'facts=true',
      ],
      'builtin:playerCard.arcade': [
        'accent=accent',
        'cover=true',
        'badges=true',
        'playCount=true',
        'facts=true',
      ],
      'builtin:playerCard.classic': ['align=center', 'accent=accent'],
      'builtin:playerCard.compact': ['stats=true', 'playCount=false', 'accent=accent'],
      'builtin:beatmapCard.arc': ['accent=accent', 'chart=true', 'facts=true'],
      'builtin:beatmapCard.block': ['accent=accent', 'chart=true', 'facts=true'],
      'builtin:beatmapCard.hairline': ['accent=accent', 'chart=true', 'facts=true'],
      'builtin:beatmapCard.arcade': ['accent=accent', 'chart=true', 'facts=true'],
      'builtin:beatmapCard.classic': ['align=center', 'accent=accent'],
      'builtin:beatmapCard.compact': ['difficulty=true', 'website=true'],
      'builtin:results.arc': ['accent=accent', 'topPlays=true', 'ppSource=true'],
      'builtin:results.block': ['accent=accent', 'topPlays=true', 'ppSource=true'],
      'builtin:results.hairline': ['accent=accent', 'topPlays=true', 'ppSource=true'],
      'builtin:results.arcade': ['accent=accent', 'topPlays=true', 'ppSource=true'],
      'builtin:results.showcase': ['strain=true', 'ranking=true', 'corners=true', 'ppSource=true'],
    });
  });

  it('stand for the templates the scenes have always drawn', () => {
    expect(sceneStyleTemplate('builtin:results.classic')).toEqual(builtinSceneTemplate());
    // The cards that are style packs have no template.
    expect(sceneStyleTemplate('builtin:beatmapCard.classic')).toBeNull();
    expect(sceneStyleTemplate('builtin:failCard.failed')).toBeNull();
  });
});

describe('resolveSceneLooks', () => {
  it('gives each scene its style and complete options, falling back where it must', () => {
    const choices = builtinSceneChoices({ align: 'left' });
    // The left-aligned card is the classic card with its alignment option.
    expect(choices.playerCard).toEqual({
      styleId: 'builtin:playerCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
    const { scenes, warnings } = resolveSceneLooks(
      {
        ...choices,
        results: { styleId: 'builtin:results.poster', options: { big: true } },
        // A style of another scene.
        beatmapCard: { styleId: 'builtin:playerCard.compact', options: {} },
      },
      BUILTIN_STYLES,
    );
    expect(scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
    expect(scenes.results).toEqual(builtinSceneChoice('results', 'builtin:results.arc'));
    expect(scenes.beatmapCard.styleId).toBe('builtin:beatmapCard.arc');
    expect(warnings.map((warning) => [warning.scene, warning.style.problem])).toEqual([
      ['beatmapCard', 'wrongType'],
      ['results', 'unknown'],
    ]);
  });

  it('completes the options of a style and drops those it does not have', () => {
    const { scenes, warnings } = resolveSceneLooks(
      {
        ...builtinSceneChoices({ align: 'center' }),
        results: { styleId: 'builtin:results.showcase', options: { strain: false, extra: 1 } },
      },
      BUILTIN_STYLES,
    );
    expect(scenes.results.options).toEqual({
      strain: false,
      ranking: true,
      corners: true,
      ppSource: true,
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
      ...builtinSceneChoices({ align: 'center' }),
      playerCard: { styleId: 'example:playerCard.plain', options: { bar: false, extra: 1 } },
    };
    const kept = resolveSceneLooks(choices, registry);
    expect(kept.warnings).toEqual([]);
    expect(kept.scenes.playerCard).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: false, colour: '#ff5050', size: 96 },
    });
    // A pack of the results is not a player card's style.
    const wrong = resolveSceneLooks(
      { ...choices, playerCard: { styleId: 'example:results.plain', options: {} } },
      registry,
    );
    expect(wrong.scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: { accent: 'accent', cover: true, badges: true, playCount: true, facts: true },
    });
    expect(wrong.warnings.map((w) => [w.scene, w.style.problem, w.style.fallback])).toEqual([
      ['playerCard', 'wrongType', 'builtin:playerCard.arc'],
    ]);
    // The pack is not installed (any more): the scene's default, with its options at their defaults.
    const gone = resolveSceneLooks(choices, BUILTIN_STYLES);
    expect(gone.scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: { accent: 'accent', cover: true, badges: true, playCount: true, facts: true },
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
      ...builtinSceneChoices({ align: 'center' }),
      playerCard: { styleId: 'example:playerCard.gone', options: { bar: false } },
    };
    expect(resolveSceneLooks(lost, registry).scenes.playerCard).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: { bar: true },
    });
    // The same option kept when the style is the scene's own.
    const own = {
      ...lost,
      playerCard: { styleId: 'builtin:playerCard.arc', options: { bar: false } },
    };
    expect(resolveSceneLooks(own, registry).scenes.playerCard.options).toEqual({ bar: false });
  });
});
