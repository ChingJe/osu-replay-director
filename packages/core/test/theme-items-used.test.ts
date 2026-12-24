// Which items of its theme a clip is drawn from: what the style pack reads (names of the theme, the
// renderer's defaults, the roles its options hold, the branches the option values select), and a
// fixed list for the failure effect. A row of the inspector is greyed for an item that is not in it.
import { describe, expect, it } from 'vitest';
import { themeItemsUsedBy, themeItemsUsedByAny } from '../src/edit/index.ts';
import type { SceneClip } from '../src/edit/edit-timeline.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { noteStylePack, themeItemsUsed } from '../src/style-packs/theme-reads.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { OptionSpec, OptionValues } from '../src/styles/option-schema.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { THEME_ITEMS } from '../src/index.ts';
import { withBuiltinTheme } from '../src/index.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { element, fail, scene } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';
import { timeline, videoTrack } from './edit-fixtures.ts';
import { packWith } from './style-pack-run-fixtures.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { withThemeItem } from '../src/index.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

const used = (id: string, options: OptionValues = {}): string[] =>
  [...themeItemsUsed(BUILTIN_STYLES.get(id)!, options)].sort();

/** A style made of the pack `manifest` (not run through the validator: only the nodes are read). */
function styleOf(
  manifest: Record<string, unknown>,
  options: readonly OptionSpec[] = [],
): StyleDefinition {
  const style: StyleDefinition = {
    id: 'test:score.reads',
    type: 'score',
    name: 'Reads',
    options,
    needs: [],
  };
  noteStylePack(style, {
    ...manifest,
    id: style.id,
    type: 'score',
  } as unknown as StylePackManifest);
  return style;
}

const flag: OptionSpec = { key: 'flag', kind: 'boolean', label: 'Flag', default: false };
const text = (colour: string): Record<string, unknown> => ({
  type: 'text',
  text: 'x',
  colour,
  font: 'theme.display',
});

const items = (style: StyleDefinition, options: OptionValues = {}): string[] =>
  [...themeItemsUsed(style, options)].sort();

describe('the items the built-in styles are drawn from', () => {
  it('are pinned for an element of the Arc set: its colours, a number font, no shadow or plate', () => {
    expect(used('builtin:pp.arc')).toEqual(
      ['accent', 'fonts.numbers', 'muted', 'surface', 'surfaceAlpha', 'text'].sort(),
    );
  });

  it('are pinned for the cards: the plate is the solid surface, so a card has no Surface opacity', () => {
    const ARC_CARD = [
      'accent',
      'card.radius',
      'fonts.body',
      'fonts.display',
      'fonts.numbers',
      'letterSpacing',
      'muted',
      'surface',
      'text',
      'uppercaseLabels',
    ];
    const results = [
      ...ARC_CARD,
      'judgement.great',
      'judgement.meh',
      'judgement.miss',
      'judgement.ok',
    ].sort();
    expect(used('builtin:playerCard.arc')).toEqual(ARC_CARD);
    expect(used('builtin:results.arc')).toEqual(results);
    // A look with square corners writes 0 and does not read the corners of the theme.
    const square = (list: string[]) => list.filter((item) => item !== 'card.radius');
    for (const set of ['block', 'hairline', 'arcade', 'riso']) {
      expect(used(`builtin:results.${set}`), set).toEqual(square(results));
      expect(used(`builtin:playerCard.${set}`), set).toEqual(square(ARC_CARD));
      expect(used(`builtin:beatmapCard.${set}`), set).toEqual(square(ARC_CARD));
    }
    for (const kind of ['playerCard', 'beatmapCard', 'results']) {
      for (const set of LOOK_IDS) {
        expect(used(`builtin:${kind}.${set}`), `${kind} ${set}`).not.toContain('surfaceAlpha');
      }
    }
  });

  it('are the accent alone for a classic score, which is drawn in Inter and white', () => {
    expect(used('builtin:score.classic')).toEqual(['accent']);
  });

  it('are none for the skin’s own looks, the countdown and a style that has no pack', () => {
    for (const id of [
      'builtin:score.skin',
      'builtin:countdown.classic',
      'builtin:playfield.stable',
      'builtin:video.plain',
    ]) {
      expect(used(id), id).toEqual([]);
    }
  });

  it('are the accent, the text and surface colours and the three fonts for each built-in thumbnail, and the muted colour for Hairline alone', () => {
    const own = ['accent', 'fonts.body', 'fonts.display', 'fonts.numbers', 'surface', 'text'];
    for (const set of ['arc', 'block', 'arcade', 'riso']) {
      expect(used(`builtin:thumbnail.${set}`), set).toEqual(own);
    }
    expect(used('builtin:thumbnail.hairline')).toEqual([...own, 'muted'].sort());
  });

  it('follow the role an option holds: the accent of a card is the theme’s accent, or what it names, or nothing', () => {
    // Custom colour: a card reads the accent through its option only, so the accent is not used.
    expect(used('builtin:results.arc', { accent: '#12ab34' })).not.toContain('accent');
    expect(used('builtin:results.arc', { accent: 'accent' })).toContain('accent');
    expect(used('builtin:results.arc', { accent: 'text' })).not.toContain('accent');
    // The thumbnails read the text, the surface and the fonts besides; the accent is what the option names.
    expect(used('builtin:thumbnail.arc', { accent: 'muted' })).toContain('muted');
    expect(used('builtin:thumbnail.arc', { accent: 'muted' })).not.toContain('accent');
    expect(used('builtin:thumbnail.arc', { accent: 'surface' })).toContain('surfaceAlpha');
    expect(used('builtin:thumbnail.arc', { accent: '#12ab34' })).not.toContain('accent');
    expect(used('builtin:thumbnail.arc', { accent: '#12ab34' })).not.toContain('muted');
  });

  it('are remembered for a style and the option values, and are the same when asked again', () => {
    const style = BUILTIN_STYLES.get('builtin:results.arc')!;
    const first = themeItemsUsed(style, { accent: 'muted' });
    expect(themeItemsUsed(style, { accent: 'muted' })).toBe(first);
    expect(themeItemsUsed(style, {})).not.toBe(first);
  });
});

describe('what a pack reads', () => {
  it('is the names of the theme it uses, each as the items it stands for', () => {
    const style = styleOf({
      root: [
        text('theme.soft'),
        { type: 'rect', fill: 'theme.surface', stroke: { width: 1, colour: 'theme.border' } },
        { type: 'rect', fill: 'theme.surfaceSolid', radius: 'theme.card.radius' },
        {
          type: 'text',
          text: '{theme.card.plate} {theme.letterSpacing}',
          colour: 'theme.faint',
          font: 'theme.numbers',
        },
      ],
    });
    expect(items(style)).toEqual(
      [
        'text',
        'muted',
        'fonts.display',
        'fonts.numbers',
        'surface',
        'surfaceAlpha',
        'border',
        'borderAlpha',
        'card.radius',
        'card.plate',
        'letterSpacing',
      ].sort(),
    );
  });

  it('has every name of the catalogue stand for some item', () => {
    for (const name of themeValues(CLASSIC_THEME).keys()) {
      // `text.shadow`, which no row sets.
      if (name === 'theme.shadow') continue;
      const style = styleOf({ root: [{ type: 'rect', fill: name }] });
      expect(items(style).length, name).toBeGreaterThan(0);
    }
  });

  it('includes the default colour and font of a text that writes none, and not when it or a group above it does', () => {
    const bare = styleOf({ root: [{ type: 'text', text: 'x' }] });
    expect(items(bare)).toEqual(['fonts.body', 'text']);
    const own = styleOf({ root: [{ type: 'text', text: 'x', colour: '#ffffff', font: 'inter' }] });
    expect(items(own)).toEqual([]);
    const inherited = styleOf({
      root: [
        {
          type: 'group',
          colour: '#ffffff',
          font: 'inter',
          children: [{ type: 'text', text: 'x' }],
        },
      ],
    });
    expect(items(inherited)).toEqual([]);
    const half = styleOf({
      root: [{ type: 'group', colour: '#ffffff', children: [{ type: 'text', text: 'x' }] }],
    });
    expect(items(half)).toEqual(['fonts.body']);
    const repeated = styleOf({
      root: [{ type: 'repeat', count: 3, max: 3, item: { type: 'text', text: 'x' } }],
    });
    expect(items(repeated)).toEqual(['fonts.body', 'text']);
    // A rect alone has no text to take the defaults.
    expect(items(styleOf({ root: [{ type: 'rect', fill: '#ffffff' }] }))).toEqual([]);
  });

  it('takes the branch the parameters select: a condition, match and pick', () => {
    const cond = styleOf(
      { root: [{ type: 'rect', fill: 'var(--flag) ? theme.muted : #ffffff' }] },
      [flag],
    );
    expect(items(cond, { flag: false })).toEqual([]);
    expect(items(cond, { flag: true })).toEqual(['muted']);
    const inverted = styleOf(
      { root: [{ type: 'rect', fill: 'not var(--flag) ? theme.text : theme.accent' }] },
      [flag],
    );
    expect(items(inverted, { flag: false })).toEqual(['text']);
    expect(items(inverted, { flag: true })).toEqual(['accent']);
    const mode: OptionSpec = {
      key: 'mode',
      kind: 'enum',
      label: 'Mode',
      default: 'a',
      choices: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
        { value: 'c', label: 'C' },
      ],
    };
    const matched = styleOf(
      {
        root: [
          {
            type: 'rect',
            fill: "match(var(--mode), 'a', theme.text, 'b', theme.muted, theme.accent)",
          },
        ],
      },
      [mode],
    );
    expect(items(matched, { mode: 'a' })).toEqual(['text']);
    expect(items(matched, { mode: 'b' })).toEqual(['muted']);
    expect(items(matched, { mode: 'c' })).toEqual(['accent']);
    const count: OptionSpec = {
      key: 'n',
      kind: 'number',
      label: 'N',
      default: 0,
      min: 0,
      max: 2,
      step: 1,
    };
    const picked = styleOf(
      { root: [{ type: 'rect', fill: 'pick(var(--n), theme.text, theme.muted, theme.accent)' }] },
      [count],
    );
    expect(items(picked, { n: 0 })).toEqual(['text']);
    expect(items(picked, { n: 2 })).toEqual(['accent']);
    // Like the runtime, an index that is not a whole number chooses nothing.
    expect(items(picked, { n: 1.5 })).toEqual([]);
  });

  it('counts the colour a text inherits when the colour it writes may come out as none', () => {
    const maybe = styleOf(
      {
        root: [{ type: 'text', text: 'x', font: 'inter', colour: 'var(--flag) ? #ff0000 : null' }],
      },
      [flag],
    );
    expect(items(maybe, { flag: true })).toEqual(['text']);
    const sure = styleOf({ root: [{ type: 'text', text: 'x', font: 'inter', colour: '#ff0000' }] });
    expect(items(sure)).toEqual([]);
  });

  it('follows a variable where it is read, and the branch a variable of the parameters selects', () => {
    const style = styleOf(
      {
        vars: { tone: 'var(--flag) ? theme.muted : #ffffff', other: 'theme.border' },
        root: [{ type: 'rect', fill: 'var(--tone)' }],
      },
      [flag],
    );
    // A variable nothing reads is not read.
    expect(items(style, { flag: true })).toEqual(['muted']);
    expect(items(style, { flag: false })).toEqual([]);
    const chosen = styleOf(
      {
        vars: { pick: 'var(--flag)', tone: 'var(--pick) ? theme.muted : theme.text' },
        root: [{ type: 'rect', fill: 'var(--tone)' }],
      },
      [flag],
    );
    expect(items(chosen, { flag: true })).toEqual(['muted']);
    expect(items(chosen, { flag: false })).toEqual(['text']);
  });

  it('counts both branches of a choice that depends on the play, which is not known here', () => {
    const style = styleOf({
      root: [{ type: 'rect', fill: 'score > 100 ? theme.text : theme.muted' }],
    });
    expect(items(style)).toEqual(['muted', 'text']);
    const viaVar = styleOf({
      vars: { big: 'score > 100' },
      root: [{ type: 'rect', fill: 'var(--big) ? theme.accent : theme.border' }],
    });
    expect(items(viaVar)).toEqual(['accent', 'border', 'borderAlpha']);
  });

  it('reads the keyframes and the texts of a template too', () => {
    const style = styleOf({
      root: [{ type: 'text', text: 'x {theme.shadow}', colour: '#ffffff', font: 'inter' }],
      keyframes: { pop: { '0%': { fill: 'theme.accent' } } },
    });
    // `theme.shadow` reads no row's field: the shadow row replaces shadows whatever a style reads.
    expect(items(style)).toEqual(['accent']);
  });

  it('counts the role of a colour or font option, only where the option is used', () => {
    const tint: OptionSpec = { key: 'tint', kind: 'colour', label: 'Tint', default: 'accent' };
    const face: OptionSpec = { key: 'face', kind: 'font', label: 'Face', default: 'display' };
    const style = styleOf(
      { root: [{ type: 'text', text: 'x', colour: 'var(--tint)', font: 'var(--face)' }] },
      [tint, face],
    );
    expect(items(style)).toEqual(['accent', 'fonts.display']);
    expect(items(style, { tint: 'muted', face: 'numbers' })).toEqual(['fonts.numbers', 'muted']);
    expect(items(style, { tint: 'surface', face: 'newsreader' })).toEqual([
      'surface',
      'surfaceAlpha',
    ]);
    // A custom colour and a shipped font are not the theme's.
    expect(items(style, { tint: '#12ab34', face: 'inter' })).toEqual([]);
    // An option no branch reads is not used.
    const idle = styleOf(
      {
        root: [
          { type: 'text', text: 'x', colour: 'var(--flag) ? var(--tint) : #ffffff', font: 'inter' },
        ],
      },
      [flag, tint],
    );
    expect(items(idle, { flag: false })).toEqual([]);
    expect(items(idle, { flag: true })).toEqual(['accent']);
  });

  it('is nothing for an option value the style does not have, and the defaults for one that is left out', () => {
    const style = styleOf(
      { root: [{ type: 'rect', fill: 'var(--flag) ? theme.muted : #ffffff' }] },
      [flag],
    );
    expect(items(style, {})).toEqual([]);
    expect(items(style, { flag: true, unknown: 5 })).toEqual(['muted']);
  });
});

describe('a pack of a third party', () => {
  /** A pack through the validator, the way it is installed. */
  function installed(root: unknown[], params: unknown[] = []): StyleDefinition {
    const manifest = packWith({ root, params });
    const style = packStyleDefinition(manifest, [], 'f'.repeat(64));
    return style;
  }

  it('can be changed in the plate, the border and its opacity it reads, and draws what was set', () => {
    const style = installed([
      { type: 'rect', width: 20, height: 20, fill: 'theme.border' },
      { type: 'text', text: '{theme.card.plate}', colour: '#ffffff', font: 'inter' },
    ]);
    expect(items(style)).toEqual(['border', 'borderAlpha', 'card.plate']);
    // What it reads when it is drawn is what was set on the clip.
    const set = withThemeItem(
      withThemeItem(CLASSIC_THEME, 'card.plate', 'outline'),
      'border',
      '#336699',
    );
    const frame = frameOf(
      packWith({
        root: [
          { type: 'rect', width: 20, height: 20, fill: 'theme.border' },
          { type: 'text', text: '{theme.card.plate}', colour: '#ffffff', font: 'inter' },
        ],
      }),
      { theme: Object.fromEntries(themeValues(set)) },
    );
    const texts = frame.filter((node) => node.type === 'text');
    expect(texts.map((node) => (node as { text: string }).text)).toEqual(['outline']);
  });

  it('lets Theme text be changed for a text that writes no colour', () => {
    const style = installed([{ type: 'text', text: 'Hello' }]);
    expect(items(style)).toEqual(['fonts.body', 'text']);
  });

  it('greys Theme muted while the switch of the option is off and frees it when it is on', () => {
    const style = installed(
      [{ type: 'text', text: 'Hi', colour: 'var(--flag) ? theme.muted : #ffffff', font: 'inter' }],
      [{ key: 'flag', kind: 'boolean', label: 'Flag', default: false }],
    );
    expect(items(style, { flag: false })).toEqual([]);
    expect(items(style, { flag: true })).toEqual(['muted']);
  });

  it('is found by the clip’s own options through the registry, a style that is not installed by the default one', () => {
    const style = installed(
      [{ type: 'text', text: 'Hi', colour: 'var(--flag) ? theme.muted : #ffffff', font: 'inter' }],
      [{ key: 'flag', kind: 'boolean', label: 'Flag', default: false }],
    );
    const styles = registryWithPacks(BUILTIN_STYLES, [style]);
    const clip = element('s', 'score', 0, 3000, { styleId: style.id, options: { flag: true } });
    // Every text of a pack can be outlined, whatever the pack reads.
    const outline = [
      'textOutline',
      'textOutlineColour',
      'textShadow',
      'shadowDistance',
      'shadowBlur',
      'shadowAngle',
      'shadowColour',
    ];
    // The rows of the group its letters fall into come with them.
    expect([...themeItemsUsedBy(clip, styles)]).toEqual([
      'muted',
      ...outline,
      'textOutline.muted',
      'textOutlineColour.muted',
    ]);
    expect([...themeItemsUsedBy({ ...clip, options: {} }, styles)]).toEqual([
      ...outline,
      'textOutline.others',
      'textOutlineColour.others',
    ]);
    // A style the registry does not have is drawn in the type's default style, with its own options.
    const gone = element('s', 'score', 0, 3000, {
      styleId: 'gone:score.x',
      options: { flag: true },
    });
    const fallback = [...themeItemsUsedBy(gone, BUILTIN_STYLES)].sort();
    const groups = ['accent', 'others'].flatMap((group) => [
      `textOutline.${group}`,
      `textOutlineColour.${group}`,
    ]);
    expect(fallback).toEqual([...used('builtin:score.classic'), ...outline, ...groups].sort());
  });
});

describe('the items of a clip’s theme that its style draws', () => {
  it('are the stamp’s for a Freeze failure effect, and none for the Classic one', () => {
    const freeze = fail('f', 0);
    expect([...themeItemsUsedBy(freeze, BUILTIN_STYLES)].sort()).toEqual(
      [
        'fonts.body',
        'fonts.display',
        'judgement.miss',
        'text',
        'textOutline',
        'textOutlineColour',
        'textOutline.text',
        'textOutlineColour.text',
        'textOutline.others',
        'textOutlineColour.others',
        'textShadow',
        'shadowDistance',
        'shadowBlur',
        'shadowAngle',
        'shadowColour',
      ].sort(),
    );
    expect(themeItemsUsedBy({ ...freeze, style: 'classic' }, BUILTIN_STYLES).size).toBe(0);
    // The accent is not among them: the stamp is not drawn in it.
    expect(themeItemsUsedBy(freeze, BUILTIN_STYLES).has('accent')).toBe(false);
  });

  it('are the union over the clips selected, so that a row is greyed only when no clip uses it', () => {
    const block = scene('b', 0, 3000, { scene: 'results', styleId: 'builtin:results.block' });
    const arc = scene('a', 0, 3000, { scene: 'results', styleId: 'builtin:results.arc' });
    const freeze = fail('f', 0);
    expect(themeItemsUsedBy(block, BUILTIN_STYLES).has('card.radius')).toBe(false);
    expect(themeItemsUsedByAny([block], BUILTIN_STYLES).has('card.radius')).toBe(false);
    expect(themeItemsUsedByAny([block, arc], BUILTIN_STYLES).has('card.radius')).toBe(true);
    expect(themeItemsUsedByAny([block, freeze], BUILTIN_STYLES).has('textShadow')).toBe(true);
    expect(themeItemsUsedByAny([], BUILTIN_STYLES).size).toBe(0);
    // Every item is in the catalogue of items.
    const all = new Set(THEME_ITEMS.map((entry) => entry.id));
    for (const item of themeItemsUsedByAny([block, arc, freeze], BUILTIN_STYLES)) {
      expect(all.has(item)).toBe(true);
    }
  });

  it('can be set on every selected clip, those that do not draw from it too', () => {
    const block = scene('b', 0, 3000, {
      scene: 'results',
      styleId: 'builtin:results.block',
      theme: withBuiltinTheme('block'),
    });
    const arc = scene('a', 4000, 3000, {
      scene: 'results',
      styleId: 'builtin:results.arc',
      theme: withBuiltinTheme('arc'),
    });
    const base = timeline({ video: [videoTrack('cards', [block, arc])] });
    const { timeline: next } = ok(base, {
      op: 'setThemeItem',
      clips: ['b', 'a'],
      item: 'card.radius',
      value: 40,
    });
    const radii = next.video[0]!.clips.map((clip) => (clip as SceneClip).theme.card.radius);
    expect(radii).toEqual([40, 40]);
  });
});
