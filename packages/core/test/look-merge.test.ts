// Merging a new version of a look into a clip the user may have changed (`mergeLook`).
import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import type { MergedLook } from '../src/edit/look-merge.ts';
import { mergeLook } from '../src/edit/look-merge.ts';
import type { Anchor } from '../src/styles/reference-frame.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { element } from './edit-fixtures.ts';

/** The look of a fresh clip, with `change` made to a copy of it. */
function look(change: (look: MergedLook) => void = () => {}): MergedLook {
  const clip = element('e', 'pp', 0, 1000, { options: { size: 1, showFc: true } });
  const result: MergedLook = structuredClone({
    options: clip.options,
    theme: clip.theme,
    anchor: clip.anchor,
    transform: clip.transform,
  });
  change(result);
  return result;
}

const BASE = look();

describe('one item, base A, the user’s value P, the new version B', () => {
  // The five cases a merge tells apart: who changed the item, and whether they agree.
  const rows: [string, (l: MergedLook) => void, (l: MergedLook) => void, number, boolean][] = [
    ['neither changed it', () => {}, () => {}, 1, false],
    [
      'only the folder changed it',
      () => {},
      (l) => ((l.options as Record<string, unknown>).size = 2),
      2,
      false,
    ],
    [
      'only the user changed it',
      (l) => ((l.options as Record<string, unknown>).size = 3),
      () => {},
      3,
      true,
    ],
    [
      'both, to the same value',
      (l) => ((l.options as Record<string, unknown>).size = 4),
      (l) => ((l.options as Record<string, unknown>).size = 4),
      4,
      false,
    ],
    [
      'both, to different values',
      (l) => ((l.options as Record<string, unknown>).size = 5),
      (l) => ((l.options as Record<string, unknown>).size = 6),
      5,
      true,
    ],
  ];
  for (const [name, user, folder, wanted, modified] of rows) {
    it(name, () => {
      const result = mergeLook(BASE, look(user), look(folder));
      expect(result.look.options.size).toBe(wanted);
      // A value the user changed is told when the new version gives another.
      expect(result.modified.includes('options.size')).toBe(modified);
    });
  }
});

describe('each kind of item', () => {
  it('merges the options key by key', () => {
    const mine = look((l) => ((l.options as Record<string, unknown>).size = 3));
    const next = look((l) => ((l.options as Record<string, unknown>).showFc = false));
    const result = mergeLook(BASE, mine, next);
    expect(result.look.options).toEqual({ size: 3, showFc: false });
    // The user's size is told: the new version gives another (the base's).
    expect(result.modified).toEqual(['options.size']);
  });

  it('adds an option the new version adds and drops one it drops, unless the user set it', () => {
    const next = look((l) => {
      l.options = { size: 1, label: 'x' };
    });
    expect(mergeLook(BASE, BASE, next).look.options).toEqual({ size: 1, label: 'x' });
    const mine = look((l) => ((l.options as Record<string, unknown>).showFc = false));
    const kept = mergeLook(BASE, mine, next);
    expect(kept.look.options).toEqual({ size: 1, showFc: false, label: 'x' });
    expect(kept.modified).toEqual(['options.showFc']);
  });

  it('fits the merged options to the new style with the function given', () => {
    const carry = (options: Readonly<Record<string, unknown>>) => {
      const { showFc: _dropped, ...rest } = options;
      return rest as never;
    };
    expect(mergeLook(BASE, BASE, BASE, carry).look.options).toEqual({ size: 1 });
  });

  it('merges again to the same look with a carry that keeps the new version’s options', () => {
    // Drops an option no style has any more, as fitting to the new style does.
    const carry = (options: Readonly<Record<string, unknown>>) => {
      const { old: _gone, ...rest } = options;
      return rest as never;
    };
    const base = look((l) => ((l.options as Record<string, unknown>).old = 1));
    const mine = look((l) => ((l.options as Record<string, unknown>).size = 3));
    const next = look((l) => ((l.options as Record<string, unknown>).showFc = false));
    const once = mergeLook(base, mine, next, carry);
    expect(once.look.options).toEqual({ size: 3, showFc: false });
    expect(mergeLook(base, once.look, next, carry)).toEqual(once);
  });

  it('leaves out a theme record the new version lacks once nothing of the user’s is in it', () => {
    const base = look((l) => {
      l.theme = { ...l.theme, extra: { glow: 1 } } as never;
    });
    const result = mergeLook(base, base, BASE);
    expect(Object.hasOwn(result.look.theme, 'extra')).toBe(false);
    const mine = look((l) => {
      l.theme = { ...l.theme, extra: { glow: 2 } } as never;
    });
    const kept = mergeLook(base, mine, BASE);
    expect((kept.look.theme as unknown as Record<string, unknown>).extra).toEqual({ glow: 2 });
    expect(kept.modified).toEqual(['theme.extra.glow']);
  });

  it('merges the theme value by value: a new accent reaches a clip whose font was changed', () => {
    const mine = look((l) => {
      l.theme = { ...l.theme, fonts: { ...l.theme.fonts, display: 'mono' as never } };
    });
    const next = look((l) => {
      l.theme = { ...l.theme, accent: '#62d26f' };
    });
    const result = mergeLook(BASE, mine, next);
    expect(result.look.theme.accent).toBe('#62d26f');
    expect(result.look.theme.fonts.display).toBe('mono');
    expect(result.look.theme.colours).toEqual(CLASSIC_THEME.colours);
    expect(result.modified).toEqual(['theme.fonts.display']);
  });

  it('tells a theme value both changed by its path', () => {
    const mine = look((l) => {
      l.theme = { ...l.theme, colours: { ...l.theme.colours, text: '#000000' } };
    });
    const next = look((l) => {
      l.theme = { ...l.theme, colours: { ...l.theme.colours, text: '#ffffff' } };
    });
    const result = mergeLook(BASE, mine, next);
    expect(result.look.theme.colours.text).toBe('#000000');
    expect(result.modified).toEqual(['theme.colours.text']);
  });

  it('keeps the anchor and the transform together, keyframes included', () => {
    // The user moved the clip; the folder changed its anchor: the place stays the user's whole.
    const mine = look((l) => {
      l.transform.position = {
        value: [10, 20],
        keys: [{ id: 'k', at: 0, value: [0, 0], curve: 'hold' }],
      };
    });
    const next = look((l) => {
      l.anchor = 'left' as Anchor;
    });
    const result = mergeLook(BASE, mine, next);
    expect(result.look.anchor).toBe(BASE.anchor);
    expect(result.look.transform).toEqual(mine.transform);
    expect(result.modified).toEqual(['place']);
    // Untouched, the place follows the folder.
    expect(mergeLook(BASE, BASE, next).look.anchor).toBe('left');
  });

  it('keeps the skin and the beatmap-skin switch together', () => {
    const mine = look((l) => {
      l.ignoreBeatmapSkin = true;
    });
    const next = look((l) => {
      l.skinId = 'skin-b';
    });
    const result = mergeLook(BASE, mine, next);
    expect([result.look.skinId, result.look.ignoreBeatmapSkin]).toEqual([undefined, true]);
    expect(result.modified).toEqual(['skin']);
    const followed = mergeLook(BASE, BASE, next).look;
    expect(followed.skinId).toBe('skin-b');
    expect(Object.hasOwn(followed, 'ignoreBeatmapSkin')).toBe(false);
  });

  it('changes nothing it is given', () => {
    const mine = look((l) => ((l.options as Record<string, unknown>).size = 3));
    const next = look((l) => {
      l.theme = { ...l.theme, accent: '#123456' };
    });
    const copies = structuredClone([BASE, mine, next]);
    mergeLook(BASE, mine, next);
    expect([BASE, mine, next]).toEqual(copies);
  });
});

describe('random bases, user changes and new versions', () => {
  const pick = <T>(rng: Rng, values: readonly T[]): T => values[Math.floor(rng() * values.length)]!;

  /** A look changed at random: some options, theme values, the place and the skin. */
  function changed(rng: Rng, from: Readonly<MergedLook>): MergedLook {
    const result = structuredClone(from) as MergedLook;
    const options = { ...result.options } as Record<string, unknown>;
    for (const key of ['size', 'showFc', 'label']) {
      const roll = rng();
      if (roll < 0.25) options[key] = pick(rng, [1, 2, 3, true, false, 'a', 'b']);
      else if (roll < 0.35) delete options[key];
    }
    result.options = options as never;
    if (rng() < 0.3) result.theme = { ...result.theme, accent: pick(rng, ['#111111', '#222222']) };
    if (rng() < 0.3) {
      result.theme = {
        ...result.theme,
        colours: { ...result.theme.colours, text: pick(rng, ['#333333', '#444444']) },
      };
    }
    if (rng() < 0.3) result.anchor = pick(rng, ['left', 'right', 'auto'] as Anchor[]);
    if (rng() < 0.2) result.transform.rect = { x: pick(rng, [1, 2]), y: 0, width: 10, height: 10 };
    if (rng() < 0.2) result.skinId = pick(rng, ['s1', 's2']);
    if (rng() < 0.2) result.ignoreBeatmapSkin = pick(rng, [true, false]);
    return result;
  }

  /** Each item of a look, by the name a merge tells it by. */
  function items(l: Readonly<MergedLook>): Map<string, unknown> {
    const result = new Map<string, unknown>();
    for (const key of ['size', 'showFc', 'label']) result.set(`options.${key}`, l.options[key]);
    result.set('theme.accent', l.theme.accent);
    result.set('theme.colours.text', l.theme.colours.text);
    result.set('place', JSON.stringify([l.anchor, l.transform]));
    result.set('skin', JSON.stringify([l.skinId ?? null, l.ignoreBeatmapSkin ?? null]));
    return result;
  }

  it('keeps what the user changed, follows the new version elsewhere, and is stable', () => {
    const rng = random(172_018);
    for (let round = 0; round < 2000; round++) {
      const base = changed(rng, BASE);
      const mine = changed(rng, base);
      const next = changed(rng, base);
      const result = mergeLook(base, mine, next);
      const [a, p, b, m] = [base, mine, next, result.look].map(items);
      for (const [name, value] of m!) {
        const userChanged = JSON.stringify(p!.get(name)) !== JSON.stringify(a!.get(name));
        expect(value, `${round} ${name}`).toEqual(userChanged ? p!.get(name) : b!.get(name));
        const told = userChanged && JSON.stringify(p!.get(name)) !== JSON.stringify(b!.get(name));
        expect(result.modified.includes(name), `${round} ${name}`).toBe(told);
      }
      const again = mergeLook(base, result.look, next);
      expect(again, `${round}`).toEqual(result);
    }
  });
});
