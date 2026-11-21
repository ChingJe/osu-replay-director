/**
 * The built-in beatmap cards written as style packs: what their manifests declare, where their
 * elements are in the frame they draw, the star rating's pill, the mod badges and the difficulty
 * bars (the parts that are not a text or a tile), and how the cards close up around what has no
 * data.
 */
import { describe, expect, it } from 'vitest';
import type { SceneData } from '../src/scenes/scene-data.ts';
import {
  BEATMAP_CARD_CLASSIC,
  classicBeatmapElements,
} from '../src/style-pack/builtin/scenes/beatmap-card-classic.ts';
import {
  BEATMAP_CARD_COMPACT,
  compactBeatmapElements,
} from '../src/style-pack/builtin/scenes/beatmap-card-compact.ts';
import { cardPack } from '../src/style-pack/builtin/scenes/card-pack.ts';
import { element, motion, rect } from '../src/style-pack/builtin/scenes/card-spec.ts';
import type { FrameNode } from '../src/style-pack/run/frame-types.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { ONLINE, OFFLINE, box, byId, cardFrame } from './scene-card-fixtures.ts';

const SETTLED = 3000;
/** The group of an element of the card: where it is, and what it holds. */
const idOf = (id: string, key = 'c'): string => `${key}${id.replaceAll('-', '')}group`;

/** The sample play with changes to its beatmap and play. */
function played(change: (data: SceneData) => void, base: SceneData = ONLINE): SceneData {
  const data = JSON.parse(JSON.stringify(base)) as SceneData;
  change(data);
  return data;
}

const textOf = (nodes: readonly FrameNode[], id: string): string | null => {
  const node = byId(nodes, id)?.node;
  return node?.type === 'text' ? node.text : null;
};

describe('the manifests of the built-in beatmap cards', () => {
  it('are sound, of the beatmap card, and say how long they are made for and when they settle', () => {
    for (const manifest of [BEATMAP_CARD_CLASSIC, BEATMAP_CARD_COMPACT]) {
      const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json'], {
        allowBuiltin: true,
      });
      expect(result.ok, manifest.id).toBe(true);
      expect(manifest.type).toBe('beatmapCard');
      expect(manifest.box).toEqual({ width: 1920, height: 1080, resize: 'scale' });
      expect(manifest.place).toEqual({ x: 0, y: 0 });
      expect(JSON.stringify(manifest.root)).not.toContain('"animations"');
    }
    // The website's statistics are the last to appear (650 ms and 480 for the classic card).
    expect(BEATMAP_CARD_CLASSIC.scene).toEqual({
      natural: 3800,
      settle: 1130,
      background: { blur: 28, dim: 0.7, colour: '#0c1220' },
    });
    expect(BEATMAP_CARD_COMPACT.scene).toEqual({
      natural: 3600,
      settle: 1100,
      background: { blur: 32, dim: 0.82, colour: '#0c0c0e' },
    });
  });

  it('have the options of the cards they replace, and an accent that follows the theme', () => {
    const summary = (params: typeof BEATMAP_CARD_CLASSIC.params) =>
      (params ?? []).map((param) => `${param.key}:${param.kind}=${String(param.default)}`);
    expect(summary(BEATMAP_CARD_CLASSIC.params)).toEqual([
      'align:enum=center',
      'accent:colour=accent',
    ]);
    expect(summary(BEATMAP_CARD_COMPACT.params)).toEqual([
      'difficulty:boolean=true',
      'website:boolean=true',
    ]);
  });
});

describe('the classic beatmap card’s frame', () => {
  it('puts the card and its elements where the description does, in either alignment', () => {
    for (const [align, key] of [
      ['center', 'c'],
      ['left', 'l'],
    ] as const) {
      const elements = classicBeatmapElements(align);
      const frame = cardFrame(BEATMAP_CARD_CLASSIC, ONLINE, { align }, SETTLED);
      for (const id of ['title', 'artist', 'version', 'mapper', 'facts', 'website']) {
        const wanted = elements.find((e) => e.id === id)!.rect;
        expect(box(byId(frame, idOf(id, key))), `${align} ${id}`).toEqual({
          x: wanted.x,
          y: wanted.y,
          width: wanted.width,
          height: wanted.height,
        });
      }
      const card = elements.find((e) => e.id === 'card')!.rect;
      expect(box(byId(frame, idOf('card', key)))).toEqual(card);
    }
  });

  it('leaves out the website’s tiles without the osu! API; the bars still hold the card’s height', () => {
    const offline = cardFrame(BEATMAP_CARD_CLASSIC, OFFLINE, { align: 'center' }, SETTLED);
    expect(byId(offline, idOf('website'))).toBeUndefined();
    expect(byId(offline, idOf('difficulty'))).toBeDefined();
    const after = box(byId(offline, idOf('card')))!;
    expect(after.height).toBe(680);
    expect(after.y + after.height / 2).toBeCloseTo(540, 9);
  });

  it('leaves out the website’s tiles when the beatmap has its answer but the play has no online data', () => {
    // An Auto play, or a player the website does not know: `scene.online` is false while the
    // website's answer for the beatmap is there.
    const data = played((d) => {
      d.online = null;
      d.player.online = null;
    });
    expect(data.beatmap.online).not.toBeNull();
    const frame = cardFrame(BEATMAP_CARD_CLASSIC, data, { align: 'center' }, SETTLED);
    expect(byId(frame, idOf('website'))).toBeUndefined();
    expect(byId(frame, idOf('facts'))).toBeDefined();
    const compact = cardFrame(BEATMAP_CARD_COMPACT, data, {}, SETTLED);
    expect(byId(compact, idOf('website'))).toBeUndefined();
    expect(box(byId(compact, idOf('card')))).toEqual(
      box(byId(cardFrame(BEATMAP_CARD_COMPACT, OFFLINE, {}, SETTLED), idOf('card'))),
    );
  });

  it('holds the place of a title, an artist or a difficulty that is an empty text', () => {
    const card = (change: (d: SceneData) => void) =>
      box(
        byId(
          cardFrame(BEATMAP_CARD_CLASSIC, played(change), { align: 'center' }, SETTLED),
          idOf('card'),
        ),
      );
    const whole = card(() => undefined);
    // What is not there is not the same as what is there and says nothing: the card closes up
    // round the first and keeps its size round the second.
    expect(
      card((d) => {
        d.beatmap.title = '';
      }),
    ).toEqual(whole);
    expect(
      card((d) => {
        d.beatmap.artist = '';
        d.beatmap.version = '';
      }),
    ).toEqual(whole);
  });

  it('draws only the layout the parameter chooses', () => {
    const frame = cardFrame(BEATMAP_CARD_CLASSIC, ONLINE, { align: 'left' }, SETTLED);
    expect(byId(frame, idOf('title', 'c'))).toBeUndefined();
    expect(byId(frame, idOf('title', 'l'))).toBeDefined();
  });
});

describe('the compact beatmap card’s frame', () => {
  const elements = compactBeatmapElements();

  it('leaves out the rows its switches turn off and centres what is left', () => {
    const full = cardFrame(BEATMAP_CARD_COMPACT, ONLINE, {}, SETTLED);
    const card = box(byId(full, idOf('card')))!;
    expect(card).toEqual(elements.find((e) => e.id === 'card')!.rect);
    // The website's row is the lowest: with it, the card keeps its height whatever the middle row.
    const noDifficulty = cardFrame(BEATMAP_CARD_COMPACT, ONLINE, { difficulty: false }, SETTLED);
    expect(byId(noDifficulty, idOf('difficulty'))).toBeUndefined();
    expect(box(byId(noDifficulty, idOf('card')))).toEqual(card);
    const noWebsite = cardFrame(BEATMAP_CARD_COMPACT, ONLINE, { website: false }, SETTLED);
    expect(byId(noWebsite, idOf('website'))).toBeUndefined();
    const smaller = box(byId(noWebsite, idOf('card')))!;
    expect(smaller.height).toBe(card.height - 100);
    expect(smaller.y + smaller.height / 2).toBeCloseTo(540, 9);
    const offline = cardFrame(BEATMAP_CARD_COMPACT, OFFLINE, {}, SETTLED);
    expect(byId(offline, idOf('website'))).toBeUndefined();
    expect(box(byId(offline, idOf('card')))).toEqual(smaller);
  });
});

describe('the pill of the star rating', () => {
  const pill = (frame: readonly FrameNode[]) => box(byId(frame, 'cstarspill'));
  const starsFrame = (stars: number | null) =>
    cardFrame(
      BEATMAP_CARD_CLASSIC,
      played((d) => {
        d.beatmap.stars = stars;
      }),
      { align: 'center' },
      SETTLED,
    );

  it('is as wide as its text and 0.6 sizes either side, from the left of the element, as high as it', () => {
    const frame = starsFrame(7.214);
    // `★ 7.21`: six characters of 15 px in the tests' font, and 18 px either side.
    expect(textOf(frame, 'cstarstext')).toBe('★ 7.21');
    expect(pill(frame)).toEqual({ x: 270, y: 416, width: 6 * 15 + 36, height: 48 });
  });

  it('keeps the text in the middle of the pill', () => {
    const frame = starsFrame(7.214);
    const text = byId(frame, 'cstarstext')!;
    const plate = byId(frame, 'cstarspill')!;
    expect(text.x).toBeCloseTo(plate.x + plate.node.width / 2, 9);
  });

  it('is no wider than the element, and shrinks a text that would run out of it', () => {
    // 11 characters of 15 px: 165, with 36 of padding more than the 170 the element has.
    const wide = starsFrame(123456.78);
    expect(pill(wide)).toMatchObject({ x: 270, width: 170 });
    const text = byId(wide, 'cstarstext')!.node;
    // Shrunk to the element less 0.6 sizes: 152.
    expect(text.type === 'text' && text.textWidth).toBeCloseTo(152, 9);
  });

  it('is the star rating’s colour, with its text colour on it, and is left out without a rating', () => {
    const frame = starsFrame(7.214);
    const plate = byId(frame, 'cstarsplate')!.node;
    const text = byId(frame, 'cstarstext')!.node;
    expect(plate.type === 'rect' && plate.fill).toMatchObject({ kind: 'colour' });
    expect(text.type === 'text' && text.colour).toMatchObject({ kind: 'colour' });
    expect(byId(starsFrame(null), 'cstarsgroup')).toBeUndefined();
    expect(byId(starsFrame(null), 'cstarspill')).toBeUndefined();
  });

  it('is rounded to half its height', () => {
    const plate = byId(starsFrame(7.214), 'cstarsplate')!.node;
    expect(plate.type === 'rect' && plate.radius).toEqual([24, 24, 24, 24]);
  });

  it('has no shadow, in a theme with one or not', () => {
    const text = byId(starsFrame(7.2), 'cstarstext')!.node;
    expect(text.type === 'text' && text.shadow).toBeNull();
  });

  it('refuses to reserve the place of an element that is not a text', () => {
    expect(() =>
      element('mods', 'modBadges', rect(0, 0, 100, 40), {
        enter: motion('rise', 0),
        reserves: true,
      }),
    ).toThrow('Only a text can reserve');
  });

  it('is only made at the left of its element', () => {
    expect(() =>
      tiny([
        element('card', 'panel', rect(100, 100, 400, 200), { enter: motion('scale', 0) }),
        element('stars', 'text', rect(120, 120, 170, 48), {
          text: '★ {beatmap.stars}',
          style: { colour: 'stars', align: 'center' },
          enter: motion('rise', 0),
        }),
      ]),
    ).toThrow('stands at the left');
  });
});

/** A card of the given elements, for the generator's own rules. */
function tiny(elements: ReturnType<typeof element>[]) {
  return cardPack({
    styleId: 'beatmapCard.tiny',
    type: 'beatmapCard',
    name: 'Tiny',
    description: 'A card for the tests.',
    natural: 3000,
    background: { blur: 10, dim: 0.5, colour: '#000000' },
    params: [],
    layouts: [{ key: 'k', elements }],
  });
}

describe('the mod badges', () => {
  it('is a row of one badge for each mod, a quarter of the height apart', () => {
    const frame = cardFrame(
      BEATMAP_CARD_CLASSIC,
      played((d) => {
        d.play.mods = [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'HR' }];
      }),
      { align: 'center' },
      SETTLED,
    );
    const row = byId(frame, 'cmodsmods')!;
    const badges = (row.node as Extract<FrameNode, { type: 'group' }>).children;
    expect(badges).toHaveLength(3);
    // Two characters of 12 px and the spacing, and 12 px of padding either side, are less than
    // 1.7 heights (68): the badges are as wide as that, 10 px apart.
    expect(badges.map((badge) => [badge.x, badge.width])).toEqual([
      [0, 68],
      [78, 68],
      [156, 68],
    ]);
    expect(row.x).toBe(270);
  });

  it('is wider than the least for a text that needs it', () => {
    const frame = cardFrame(
      BEATMAP_CARD_CLASSIC,
      played((d) => {
        d.play.mods = [{ acronym: 'ABCDEFGH' }];
      }),
      { align: 'center' },
      SETTLED,
    );
    const badge = (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>)
      .children[0]!;
    // Eight characters of 12 px and 0.96 spacing, and 24 px of padding.
    expect(badge.width).toBeCloseTo(8 * 12.96 + 24, 9);
  });

  it('keeps each text in the middle of its badge', () => {
    const frame = cardFrame(
      BEATMAP_CARD_CLASSIC,
      played((d) => {
        d.play.mods = [{ acronym: 'HD' }, { acronym: 'ABCDEFGH' }];
      }),
      { align: 'center' },
      SETTLED,
    );
    const badges = (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>)
      .children as Extract<FrameNode, { type: 'group' }>[];
    for (const badge of badges) {
      const text = badge.children.find((child) => child.type === 'text')!;
      expect(text.x, badge.id ?? undefined).toBeCloseTo(badge.width / 2, 9);
    }
  });

  it('says NM for a play with no mods or only Classic, and leaves Classic out of any play', () => {
    const texts = (acronyms: string[], client: 'stable' | 'lazer') => {
      const frame = cardFrame(
        BEATMAP_CARD_CLASSIC,
        played((d) => {
          d.play.client = client;
          d.play.mods = acronyms.map((acronym) => ({ acronym }));
        }),
        { align: 'center' },
        SETTLED,
      );
      return (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>).children.map(
        (badge) =>
          (badge as Extract<FrameNode, { type: 'group' }>).children
            .filter((child) => child.type === 'text')
            .map((child) => (child.type === 'text' ? child.text : ''))
            .join(''),
      );
    };
    expect(texts([], 'stable')).toEqual(['NM']);
    expect(texts(['CL'], 'lazer')).toEqual(['NM']);
    expect(texts(['CL', 'HD', 'DT'], 'lazer')).toEqual(['HD', 'DT']);
  });

  it('has room for as many mods as a play’s list holds', () => {
    const frame = (count: number) =>
      cardFrame(
        BEATMAP_CARD_CLASSIC,
        played((d) => {
          d.play.mods = Array.from({ length: count }, () => ({ acronym: 'HD' }));
        }),
        { align: 'center' },
        SETTLED,
      );
    const count = (count: number) =>
      (byId(frame(count), 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>).children
        .length;
    expect(count(12)).toBe(12);
    expect(count(40)).toBe(32);
  });

  it('puts a row at the left, the middle or the right of its box as the element is aligned', () => {
    const row = (align: 'left' | 'center' | 'right') => {
      const manifest = tiny([
        element('card', 'panel', rect(100, 100, 500, 200), { enter: motion('scale', 0) }),
        element('mods', 'modBadges', rect(120, 120, 400, 40), {
          style: { size: 24, weight: 800, colour: 'text', align },
          enter: motion('rise', 0),
        }),
      ]);
      const frame = cardFrame(manifest, ONLINE, {}, SETTLED);
      return (byId(frame, 'kmodsmods')!.node as Extract<FrameNode, { type: 'group' }>).children.map(
        (badge) => badge.x,
      );
    };
    // Two badges of 68 and a gap of 10: 146 in a box of 400.
    expect(row('left')).toEqual([0, 78]);
    expect(row('center')).toEqual([127, 205]);
    expect(row('right')).toEqual([254, 332]);
  });

  it('run out of their box when there are more than it holds, without the card growing round them', () => {
    const card = (acronyms: string[], layout: 'classic' | 'compact') => {
      const data = played((d) => {
        d.play.mods = acronyms.map((acronym) => ({ acronym }));
      });
      const frame =
        layout === 'classic'
          ? cardFrame(BEATMAP_CARD_CLASSIC, data, { align: 'center' }, SETTLED)
          : cardFrame(BEATMAP_CARD_COMPACT, data, {}, SETTLED);
      return [box(byId(frame, idOf('card'))), box(byId(frame, idOf('mods')))];
    };
    const many = Array.from({ length: 20 }, () => 'HD');
    for (const layout of ['classic', 'compact'] as const) {
      expect(card(many, layout), layout).toEqual(card(['HD'], layout));
    }
    // The compact card’s row is flush right: the badges that do not fit are cut off at the left.
    const frame = cardFrame(
      BEATMAP_CARD_COMPACT,
      played((d) => {
        d.play.mods = many.map((acronym) => ({ acronym }));
      }),
      {},
      SETTLED,
    );
    const first = (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>)
      .children[0]!;
    expect(first.x).toBe(360 - (20 * 68 + 19 * 10));
  });

  it('are coloured by the kind of mod, with the light text of NM on its dark badge', () => {
    const colours = (acronyms: string[]) => {
      const frame = cardFrame(
        BEATMAP_CARD_CLASSIC,
        played((d) => {
          d.play.mods = acronyms.map((acronym) => ({ acronym }));
        }),
        { align: 'center' },
        SETTLED,
      );
      const hex = (colour: unknown): string => {
        const { r, g, b } = colour as { r: number; g: number; b: number };
        return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
      };
      return (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>).children.map(
        (badge) => {
          const parts = (badge as Extract<FrameNode, { type: 'group' }>).children;
          const plate = parts[0]!;
          const text = parts[2]!;
          return [
            plate.type === 'rect' ? hex(plate.fill) : '',
            text.type === 'text' ? hex(text.colour) : '',
          ];
        },
      );
    };
    const light = '#ffd36e';
    const dark = '#141821';
    expect(colours(['HD', 'FL', 'FI', 'BL'])).toEqual(Array(4).fill([light, dark]));
    expect(colours(['HR', 'SD', 'PF'])).toEqual(Array(3).fill(['#ff8a7a', dark]));
    expect(colours(['DT', 'NC', 'DA'])).toEqual(Array(3).fill(['#c79bff', dark]));
    expect(colours(['EZ', 'NF', 'HT', 'DC'])).toEqual(Array(4).fill(['#8fe3a5', dark]));
    expect(colours(['RX', 'AP', 'AT', 'SO', 'CN'])).toEqual(Array(5).fill(['#7cc4ff', dark]));
    // A mod without a kind, and none.
    expect(colours(['TD', 'ZZ'])).toEqual(Array(2).fill(['#b4bccb', dark]));
    expect(colours([])).toEqual([['#3a4150', '#b4bccb']]);
  });

  it('are rounded by a quarter of their height, no more than the theme rounds its cards', () => {
    const radius = (theme: typeof CLASSIC_THEME) => {
      const frame = cardFrame(BEATMAP_CARD_CLASSIC, ONLINE, { align: 'center' }, SETTLED, theme);
      const badge = (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>)
        .children[0] as Extract<FrameNode, { type: 'group' }>;
      const plate = badge.children[0]!;
      return plate.type === 'rect' ? plate.radius[0] : null;
    };
    expect(radius(CLASSIC_THEME)).toBe(10);
    expect(radius(DIRECTOR_THEME)).toBe(4);
  });

  it('puts the row at the right of the compact card’s box, by the layout’s alignment', () => {
    const frame = cardFrame(
      BEATMAP_CARD_COMPACT,
      played((d) => {
        d.play.mods = [{ acronym: 'HD' }, { acronym: 'DT' }];
      }),
      {},
      SETTLED,
    );
    const badges = (byId(frame, 'cmodsmods')!.node as Extract<FrameNode, { type: 'group' }>)
      .children;
    // Two badges of 1.7 heights (68), 10 apart, against the right edge of a box 360 wide.
    expect(badges.map((badge) => badge.x)).toEqual([360 - 146, 360 - 68]);
  });
});

describe('the difficulty bars', () => {
  const bar = (time: number, data: SceneData = ONLINE) => {
    const frame = cardFrame(BEATMAP_CARD_CLASSIC, data, { align: 'center' }, time);
    return (name: string) => byId(frame, `cdifficulty${name}`);
  };

  it('write each value and what it means, right-aligned from the right edge of the box', () => {
    const at = bar(SETTLED);
    // AR 10.33 and its approach time; HP has none.
    expect(textOf([at('arvalue')!.node], 'cdifficultyarvalue')).toBe('10.33');
    expect(at('hpextra')).toBeUndefined();
    expect(at('arextra')).toBeDefined();
  });

  it('fill from the left, in the accent colour, a row after another from 100 ms after the element', () => {
    // The element comes in 450 ms into the card's time, the bar of the first row 100 ms after.
    expect(bar(550)('arbar')).toBeUndefined();
    const half = bar(450 + 100 + 350)('arbar')!.node;
    // The sample's AR is 10.333 of 11: 94 % of 500 px at the end; an ease-out has 87.5 % at the half.
    expect(half.width).toBeCloseTo(500 * (10.333 / 11) * (1 - 0.5 ** 3), 6);
    const done = bar(450 + 100 + 700)('arbar')!.node;
    expect(done.width).toBeCloseTo((500 * 10.333) / 11, 6);
    // The next row is 70 ms behind.
    expect(bar(450 + 100 + 700)('odbar')!.node.width).toBeLessThan((500 * 9.778) / 11);
  });

  it('hold a bar at a full width for a value above the most it shows, and no bar for 0', () => {
    const over = played((d) => void Object.assign(d.beatmap, { ar: 13.3, hp: 0 }));
    expect(bar(SETTLED, over)('arbar')!.node.width).toBe(500);
    expect(bar(SETTLED, over)('hpbar')).toBeUndefined();
  });

  it('start to show a fill once it is more than half a pixel wide', () => {
    let first: number | null = null;
    for (let time = 550; time < 700 && first === null; time += 0.01) {
      const node = bar(time)('arbar')?.node;
      if (node !== undefined) first = node.width;
    }
    expect(first).toBeGreaterThan(0.5);
    expect(first).toBeLessThan(0.52);
  });

  it('round the track and the fill by 6 px, no more than the theme rounds its cards or half the fill', () => {
    const corner = (theme: typeof CLASSIC_THEME, time: number, name: string) => {
      const frame = cardFrame(BEATMAP_CARD_CLASSIC, ONLINE, { align: 'center' }, time, theme);
      const node = byId(frame, `cdifficulty${name}`)!.node;
      return node.type === 'rect' ? node.radius[0] : null;
    };
    expect(corner(CLASSIC_THEME, SETTLED, 'artrack')).toBe(6);
    expect(corner(DIRECTOR_THEME, SETTLED, 'artrack')).toBe(4);
    expect(corner(CLASSIC_THEME, SETTLED, 'arbar')).toBe(6);
    expect(corner(DIRECTOR_THEME, SETTLED, 'arbar')).toBe(4);
    // A fill that is not yet wide is rounded by half of its width at most.
    const frame = bar(450 + 100 + 40)('arbar')!.node;
    expect(frame.type === 'rect' && frame.radius[0]).toBeLessThanOrEqual(frame.width / 2);
  });

  it('spaces the names of the bars by the theme’s spacing and 0.04 sizes', () => {
    const frame = cardFrame(
      BEATMAP_CARD_CLASSIC,
      ONLINE,
      { align: 'center' },
      SETTLED,
      DIRECTOR_THEME,
    );
    const name = byId(frame, 'cdifficultyarname')!.node;
    expect(name.type === 'text' && name.letterSpacing).toBeCloseTo((0.04 + 0.08) * 24, 9);
  });

  it('keep a bar’s ends no rounder than the bar is wide', () => {
    const early = bar(450 + 100 + 60)('arbar')!.node;
    expect(early.type === 'rect' && early.radius[0]).toBeLessThanOrEqual(early.width / 2);
  });
});
