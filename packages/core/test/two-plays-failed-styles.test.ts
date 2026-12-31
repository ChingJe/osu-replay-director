/** What the styles of two plays say and dim once one of the plays has failed. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { packIdOf, TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import type { TwoPlayLook } from '../../../test-support/two-play-looks.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { REFERENCE_FRAMES } from '../src/styles/reference-frame.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { placed } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';

type Side = 'left' | 'right';

interface Told {
  readonly failed?: Side | 'both';
  readonly at?: number;
  readonly name?: string;
  readonly mods?: readonly string[];
  readonly pp?: readonly [number, number];
}

const FAILED_AT = 84_000;
const SIDES = ['left', 'right'] as const;
const MANY_MODS = ['HD', 'HR', 'DT', 'FL', 'SD'];
/** The mods of a player, whole; the looks that mirror a row name it by its side. */
const MODS = /(?:^|-)mods$/u;

const themeOf = ({ look }: TwoPlayLook) => BUILTIN_THEMES[themeIdOfLook(look)];

const manifestOf = (type: string, { look, shape }: TwoPlayLook): StylePackManifest =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === packIdOf(type, look, shape))!.manifest;

const has = (told: Told, side: Side): boolean => told.failed === side || told.failed === 'both';

function valuesOf(told: Told, side: Side): Record<string, Value> {
  const at = told.at ?? FAILED_AT;
  const [left, right] = told.pp ?? [355, 329];
  return {
    'left.pp': left,
    'right.pp': right,
    'left.failed.time': has(told, 'left') ? at : null,
    'right.failed.time': has(told, 'right') ? at : null,
    'failed.time': has(told, side) ? at : null,
    failed: has(told, side),
    'player.name': told.name ?? 'Marlowick',
    'player.avatarUrl': null,
    'play.modList': (told.mods ?? ['HR']).map((acronym) => ({ acronym })),
  };
}

/** The frame of the element of `type` that stands on `side`, and the box it is drawn in. */
function element(look: TwoPlayLook, type: string, told: Told, side: Side) {
  const manifest = manifestOf(type, look);
  const theme = themeOf(look);
  const params = (manifest.params ?? []).some((param) => param.key === 'side') ? { side } : {};
  const frame = frameIn(
    manifest,
    {
      name: 'told',
      values: valuesOf(told, side),
      params,
      measurer: fontMeasurer(theme.fonts),
    },
    theme,
  );
  return { frame, box: manifest.box!, place: manifest.place! };
}

const nodes = (frame: readonly FrameNode[]) => placed(frame).map(({ node }) => node);

const texts = (frame: readonly FrameNode[]): TextFrame[] =>
  nodes(frame).filter((node): node is TextFrame => node.type === 'text' && node.opacity > 0);

const failedText = (frame: readonly FrameNode[]): string[] =>
  texts(frame)
    .filter((node) => /^failed /iu.test(node.text))
    // Some looks write it in capitals.
    .map((node) => node.text.toLowerCase());

/** The opacity a node is drawn at, with that of the groups round it. */
function opacities(frame: readonly FrameNode[], round = 1): Map<string, number> {
  const found = new Map<string, number>();
  for (const node of frame) {
    const opacity = round * node.opacity;
    found.set(node.id!, opacity);
    if (node.type === 'group') {
      for (const [id, inner] of opacities(node.children, opacity)) found.set(id, inner);
    }
  }
  return found;
}

/** The elements of a side, each in its place in the frame: everything that stands on the picture. */
function whole(look: TwoPlayLook, told: Told): FrameNode[] {
  const sided = SIDES.flatMap((side) =>
    ['playerInfo', 'accuracy'].map((type) => ({ type, side })),
  ).filter(
    // Where an accuracy style has no side, the one element holds the line of each play by turns.
    ({ type, side }) =>
      side === 'left' ||
      (manifestOf(type, look).params ?? []).some((param) => param.key === 'side'),
  );
  return [...sided, { type: 'comparison', side: 'left' as const }].flatMap(({ type, side }) => {
    const { frame, box, place } = element(look, type, told, side);
    const across =
      side === 'right' && look.shape === 'horizontal'
        ? REFERENCE_FRAMES.horizontal.width - place.x - box.width
        : place.x;
    return frame.map((node) => ({ ...node, x: node.x + across, y: node.y + place.y }));
  });
}

const CASES = TWO_PLAY_LOOKS.map((look) => [`${look.look} ${look.shape}`, look] as const);

/** The pp, and the picture, of a failed play in each look. */
const DIM: Readonly<Record<string, readonly [pp: number, picture: number]>> = {
  arc: [0.6, 0.55],
  block: [0.6, 0.55],
  hairline: [0.6, 0.55],
  arcade: [0.6, 0.55],
  riso: [0.6, 0.6],
  visor: [0.55, 0.55],
  facet: [0.55, 0.55],
};

describe.each(CASES)('a play that failed, %s', (_name, look) => {
  const horizontal = look.shape === 'horizontal';

  it('is told of on its side, by the time of the map', () => {
    for (const side of SIDES) {
      const told = { failed: side } as const;
      const figures = element(look, 'accuracy', told, side);
      const player = element(look, 'playerInfo', told, side).frame;
      expect(failedText(horizontal ? figures.frame : player)).toEqual(['failed 1:24']);
      expect(failedText(horizontal ? player : figures.frame)).toEqual([]);
      expect(failedText(element(look, 'comparison', told, 'left').frame)).toEqual([]);
      if (horizontal) {
        const [line] = placed(figures.frame).filter(({ node }) => node.id!.endsWith('failed'));
        expect(line!.x < figures.box.width / 2).toBe(side === 'left');
      }
    }
  });

  it.each([
    [0, 'Failed 0:00'],
    [5999, 'Failed 0:05'],
    [59_999, 'Failed 0:59'],
    [605_000, 'Failed 10:05'],
  ])('writes %i ms as %s', (at, words) => {
    const type = horizontal ? 'accuracy' : 'playerInfo';
    expect(failedText(element(look, type, { failed: 'left', at }, 'left').frame)).toEqual([
      words.toLowerCase(),
    ]);
  });

  it('dims its pp, its picture and its figures, and nothing of the other play', () => {
    const [pp, picture] = DIM[look.look]!;
    for (const type of ['comparison', 'playerInfo', 'accuracy']) {
      const before = opacities(element(look, type, {}, 'left').frame);
      for (const failed of SIDES) {
        const after = opacities(element(look, type, { failed }, 'left').frame);
        const changed = [...after].flatMap(([id, opacity]) => {
          const was = before.get(id);
          return was === undefined || was === opacity ? [] : [[id, opacity / was] as const];
        });
        if (type === 'comparison') {
          expect(changed.length, `${failed} pp`).toBeGreaterThan(0);
          for (const [id, ratio] of changed) {
            expect(id).toMatch(new RegExp(`^${failed}-(pp|unit)`, 'u'));
            expect(ratio).toBeCloseTo(pp, 9);
          }
        } else if (failed === 'right') {
          // An element of the left side says nothing of the play on the right.
          expect(changed, type).toEqual([]);
        } else if (type === 'accuracy') {
          const dimmed = texts(element(look, type, { failed }, 'left').frame).filter(
            (node) => !/^failed /iu.test(node.text),
          );
          expect(dimmed.length).toBeGreaterThan(2);
          for (const node of dimmed) expect(after.get(node.id!), node.id!).toBeCloseTo(0.6, 9);
        } else {
          const ratios = new Map(changed);
          expect(ratios.get('initial') ?? ratios.get(`left-initial`)).toBeCloseTo(picture, 9);
          expect([...ratios.keys()].filter((id) => /name/u.test(id))).toEqual([]);
          expect([...ratios.keys()].some((id) => MODS.test(id))).toBe(look.look === 'arc');
        }
      }
    }
  });

  it('keeps its figures written and the difference as it was, though it leads', () => {
    const told = { failed: 'right', pp: [1234, 1500] } as const;
    const words = (frame: readonly FrameNode[]) =>
      texts(frame)
        .map((node) => node.text)
        .filter((text) => !/^failed /iu.test(text));
    expect(words(element(look, 'comparison', told, 'left').frame)).toEqual(
      words(element(look, 'comparison', { pp: told.pp }, 'left').frame),
    );
  });

  it.each([
    ['a short name', {}],
    ['a long name and five mods', { name: 'Wilhelmina-Oakenshield', mods: MANY_MODS }],
  ])('has no text over another or out of its box, %s', (_case, more) => {
    const told: Told = { failed: 'both', pp: [1234, 1500], ...more };
    const measurer = fontMeasurer(themeOf(look).fonts);
    const frame = REFERENCE_FRAMES[look.shape];
    const found = (of: Told) =>
      checkTextBoxes(whole(look, of), frame, measurer, themeOf(look).fonts).violations.filter(
        ({ a, b }) => `${a} ${b ?? ''}`.includes('failed'),
      );
    expect(found(told)).toEqual([]);
    for (const side of SIDES) {
      for (const type of ['comparison', 'playerInfo', 'accuracy']) {
        const { frame: own, box } = element(look, type, told, side);
        expect(
          checkTextBoxes(own, box, measurer, themeOf(look).fonts).violations.filter(({ a }) =>
            a.includes('failed'),
          ),
          `${side} ${type}`,
        ).toEqual([]);
      }
    }
  });
});

describe('the row of a name in a vertical video', () => {
  const VERTICALS = CASES.filter(([, look]) => look.shape === 'vertical');
  const mods = (frame: readonly FrameNode[]) => nodes(frame).filter((node) => MODS.test(node.id!));
  const name = (frame: readonly FrameNode[]) =>
    texts(frame).find((node) => node.id!.endsWith('name'))!;
  const LONG = { name: 'Wilhelmina-Oakenshield', mods: MANY_MODS } as const;

  it.each(VERTICALS)('leaves out the mods of a failed play for its line, %s', (_name, look) => {
    for (const side of SIDES) {
      const playing = element(look, 'playerInfo', LONG, side).frame;
      const failed = element(look, 'playerInfo', { ...LONG, failed: side }, side).frame;
      expect(mods(playing)).toHaveLength(1);
      expect(mods(failed)).toHaveLength(0);
      expect(failedText(failed)).toEqual(['failed 1:24']);
      // Without the mods there is room for more of it.
      expect(name(failed).shrink ?? 1).toBeGreaterThan(name(playing).shrink ?? 1);
    }
  });

  it.each(VERTICALS)('keeps them where all of it fits, %s', (_name, look) => {
    const failed = element(look, 'playerInfo', { failed: 'left', name: 'Vey' }, 'left').frame;
    expect(mods(failed)).toHaveLength(1);
    expect(failedText(failed)).toEqual(['failed 1:24']);
  });
});
