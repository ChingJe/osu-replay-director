import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { builtinSceneTemplate } from '../../../test-support/scene-templates.ts';
import type { SceneTemplate } from '../src/scenes/scene-data.ts';
import { checkSceneTemplate } from '../src/scenes/check-template.ts';
import {
  builtinSceneLook,
  builtinSceneLooks,
  resolveSceneLooks,
  sceneChoices,
  sceneStyleTemplate,
} from '../src/scenes/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';

const check = (value: unknown) => firstProblem(() => checkSceneTemplate(value, 'template'));

describe('scene styles', () => {
  it('give every built-in scene style its built-in template, which passes the check', () => {
    for (const kind of SCENE_KINDS) {
      const styles = BUILTIN_STYLES.stylesOf(kind);
      expect(styles.length).toBeGreaterThan(0);
      for (const style of styles) {
        const template = sceneStyleTemplate(style.id);
        expect(template?.kind).toBe(kind);
        expect(check(template)).toBeNull();
        expect(builtinSceneLook(kind, style.id)).toEqual({
          styleId: style.id,
          options: Object.fromEntries(style.options.map((option) => [option.key, option.default])),
          template,
        });
        // Every switch a template's elements name is a switch of its style.
        const switches = style.options.filter((o) => o.kind === 'boolean').map((o) => o.key);
        for (const element of template!.elements) {
          if (element.option !== undefined) expect(switches, style.id).toContain(element.option);
        }
        // And every option of a scene style is used by its template.
        for (const key of switches) {
          expect(
            template!.elements.some((e) => e.option === key),
            `${style.id} ${key}`,
          ).toBe(true);
        }
      }
    }
    expect(sceneStyleTemplate('builtin:results.poster')).toBeNull();
    expect(() => builtinSceneLook('results', 'builtin:playerCard.left')).toThrow(RangeError);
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
      'builtin:playerCard.centred',
      'builtin:playerCard.left',
      'builtin:playerCard.compact',
      'builtin:beatmapCard.centred',
      'builtin:beatmapCard.left',
      'builtin:beatmapCard.compact',
      'builtin:results.classic',
      'builtin:results.showcase',
    ]);
    expect(
      Object.fromEntries(
        BUILTIN_STYLES.styles
          .filter((style) => (SCENE_KINDS as readonly string[]).includes(style.type))
          .filter((style) => style.options.length > 0)
          .map((style) => [style.id, style.options.map((o) => `${o.key}=${String(o.default)}`)]),
      ),
    ).toEqual({
      'builtin:playerCard.compact': ['stats=true', 'playCount=false'],
      'builtin:beatmapCard.compact': ['difficulty=true', 'website=true'],
      'builtin:results.showcase': ['strain=true', 'ranking=true', 'corners=true', 'ppSource=true'],
    });
  });

  it('stand for the templates the scenes have always drawn', () => {
    expect(sceneStyleTemplate('builtin:playerCard.left')).toEqual(
      builtinSceneTemplate('playerCard', { align: 'left' }),
    );
    expect(sceneStyleTemplate('builtin:beatmapCard.centred')).toEqual(
      builtinSceneTemplate('beatmapCard', { align: 'center' }),
    );
    expect(sceneStyleTemplate('builtin:failCard.failed')).toBeNull();
  });
});

describe('resolveSceneLooks', () => {
  it('gives each scene its style, options and template, falling back where it must', () => {
    const choices = sceneChoices(builtinSceneLooks({ align: 'left' }));
    expect(choices.playerCard).toEqual({ styleId: 'builtin:playerCard.left', options: {} });
    const { scenes, warnings } = resolveSceneLooks(
      {
        ...choices,
        results: { styleId: 'builtin:results.poster', options: { big: true } },
        // A style of another scene.
        beatmapCard: { styleId: 'builtin:playerCard.left', options: {} },
      },
      BUILTIN_STYLES,
    );
    expect(scenes.playerCard).toEqual(builtinSceneLook('playerCard', 'builtin:playerCard.left'));
    expect(scenes.results).toEqual(builtinSceneLook('results', 'builtin:results.classic'));
    expect(scenes.beatmapCard.styleId).toBe('builtin:beatmapCard.centred');
    expect(warnings.map((warning) => [warning.scene, warning.style.problem])).toEqual([
      ['beatmapCard', 'wrongType'],
      ['results', 'unknown'],
    ]);
  });
});

describe('checkSceneTemplate', () => {
  const template = (): SceneTemplate & Record<string, unknown> =>
    sceneStyleTemplate('builtin:results.classic') as SceneTemplate & Record<string, unknown>;

  it('names the first wrong field', () => {
    const cases: [string, (t: SceneTemplate & Record<string, unknown>) => void][] = [
      ['template.background.dim must be a number from 0 to 1', (t) => (t.background.dim = 1.5)],
      ['template.background.blur must be a number from 0 to 100', (t) => (t.background.blur = 101)],
      [
        'template.background must be an object with the fields',
        (t) => Object.assign(t.background, { kind: 'solid' }),
      ],
      ['template.background.colour must be a colour', (t) => (t.background.colour = 'dark blue')],
      ['template.kind must be one of', (t) => Object.assign(t, { kind: 'credits' })],
      ['template must be an object with the fields', (t) => (t.extra = 1)],
      [
        'template.elements[1].id must be different from the other elements',
        (t) => (t.elements[1]!.id = t.elements[0]!.id),
      ],
      [
        'template.elements[0].style.weight must be one of',
        (t) => Object.assign(t.elements[0]!.style, { weight: 900 }),
      ],
      [
        'template.elements[0].enter.delayMs must be a number',
        (t) => (t.elements[0]!.enter.delayMs = -1),
      ],
      [
        'template.elements[0].failPoint must be true or false',
        (t) => Object.assign(t.elements[0]!, { failPoint: 1 }),
      ],
      [
        'template.elements[0].plate must be true or false',
        (t) => Object.assign(t.elements[0]!, { plate: 'yes' }),
      ],
      [
        'template.elements[0].requires must be different requirements',
        (t) => (t.elements[0]!.requires = ['online', 'online']),
      ],
      ['template.elements[0].text must be a text', (t) => (t.elements[0]!.text = 'x'.repeat(2001))],
      [
        'template.elements[0].option must be an option key',
        (t) => (t.elements[0]!.option = 'Not a key'),
      ],
    ];
    for (const [message, edit] of cases) {
      const value = template();
      edit(value);
      expect(check(value)).toContain(message);
    }
  });

  it('accepts the font roles and an element tied to a switch of its style', () => {
    const value = template();
    value.elements[0]!.option = 'topPlays';
    value.elements[0]!.style.font = 'numbers';
    expect(check(value)).toBeNull();
    Object.assign(value.elements[0]!.style, { font: 'mono' });
    expect(check(value)).toContain('template.elements[0].style.font must be one of');
  });
});
