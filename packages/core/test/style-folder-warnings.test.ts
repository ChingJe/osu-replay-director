/**
 * What the check of a folder of styles warns of in a style it does not refuse: the shapes of an
 * element of the HUD drawn outside the style's box, still and as they pulse with the beat.
 */
import { describe, expect, it, vi } from 'vitest';
import { beatSteps } from '../src/style-folders/hud-states.ts';
import { previewCases } from '../src/style-folders/preview-cases.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import { singlePreviewStyle } from '../src/style-folders/preview-styles.ts';
import { beatStepsFor, styleWarnings } from '../src/style-folders/style-warnings.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { isSceneType, isThumbnailType } from '../src/style-packs/catalogue.ts';
import { KNOWN_STYLE_WARNINGS } from '../../../test-support/style-warning-allowlist.ts';
import { checkedPacks } from './set-pack-states.ts';
import { packWith } from './style-pack-run-fixtures.ts';

// Counts the frames the check draws, drawing them as ever.
vi.mock('../src/style-packs/run/frame.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/style-packs/run/frame.ts')>();
  return { ...original, evaluateFrame: vi.fn(original.evaluateFrame) };
});

/** The warnings of `manifest` as the check of a style folder gives them. */
function warningsOf(manifest: StylePackManifest): string[] {
  const input = singlePreviewStyle({ manifest, needs: [], sha256: '0'.repeat(64) });
  return styleWarnings(input).map((warning) => warning.message);
}

/** A line across the middle of the box (300 by 80), from edge to edge, `width` thick. */
const line = (width: number) => ({
  type: 'polygon',
  id: 'rule',
  points: [
    [0, 40],
    [300, 40],
  ],
  close: 'none',
  stroke: { width, colour: '#ffffff' },
});

/** A plate 280 wide in a box 300 wide that grows by up to 10 % towards the middle of a beat. */
const PULSE = {
  type: 'rect',
  id: 'plate',
  x: 10,
  y: 10,
  width: 280,
  height: 60,
  origin: ['50%', '50%'],
  scale: 'beat.phase != null ? 1 + 0.1 * (1 - abs(beat.phase * 2 - 1)) : 1',
  fill: '#ffffff',
};

describe('the warnings of a style', () => {
  it('name a line whose stroke runs half its width out of the box', () => {
    expect(warningsOf(packWith({ root: [line(4)] }))).toEqual([
      'the polygon "rule" is drawn 2 px past the left edge of the style\'s box (300 × 80) in the state "start", where it can cover what is next to it: its points are inside, but half the width of its line (2 px) lies outside them. Move it in or make it smaller by 2 px or more',
    ]);
    // Moved in by half its width, the same line is inside.
    const inside = {
      ...line(4),
      points: [
        [2, 40],
        [298, 40],
      ],
    };
    expect(warningsOf(packWith({ root: [inside] }))).toEqual([]);
  });

  it('name a shape that the beat pulse scales out of the box, at the largest it gets', () => {
    // 280 wide in the middle of a box 300 wide, pulsing up to 10 % larger in the middle of a
    // beat: 308 wide then, 4 px out on each side. At the start of a beat, where the state "start"
    // is, it has its own size and fits.
    expect(warningsOf(packWith({ root: [PULSE] }))).toEqual([
      'the rect "plate" moves past the left edge of the style\'s box (300 × 80) with the beat: at its largest (scale 1.1, at beat.phase 0.5 in the state "start") it is drawn 4 px outside, where it can cover what is next to it. Make it smaller or move it in by 4 px or more, so that it stays inside at that size',
    ]);
    expect(warningsOf(packWith({ root: [{ ...PULSE, scale: 1 }] }))).toEqual([]);
  });

  it('draw a style once in each state, and at every step of the beat only when it reads the beat', () => {
    const drawn = vi.mocked(evaluateFrame);
    const states = (manifest: StylePackManifest): number => {
      const { theme, options } = singlePreviewStyle({ manifest, needs: [], sha256: '' });
      return previewCases(manifest, theme, options).filter(
        (entry) => !entry.moving && entry.request.surface === 'hud',
      ).length;
    };
    const still = packWith({ root: [line(2)] });
    drawn.mockClear();
    warningsOf(still);
    expect(drawn).toHaveBeenCalledTimes(states(still));
    const pulsing = packWith({ root: [PULSE] });
    drawn.mockClear();
    warningsOf(pulsing);
    // The phase alone is drawn at every step of the beat, out of kiai only.
    const phases = beatSteps().filter((step) => !step.kiai).length;
    expect(drawn).toHaveBeenCalledTimes(states(pulsing) * (phases + 1));
    const both = packWith({ root: [{ ...PULSE, scale: `kiai ? 1 : ${PULSE.scale}` }] });
    drawn.mockClear();
    warningsOf(both);
    expect(drawn).toHaveBeenCalledTimes(states(both) * (beatSteps().length + 1));
    // Kiai alone is drawn in and out of kiai, at one step of the beat each.
    const kiai = packWith({ root: [{ ...PULSE, scale: 'kiai ? 1.1 : 1' }] });
    drawn.mockClear();
    warningsOf(kiai);
    expect(drawn).toHaveBeenCalledTimes(states(kiai) * (2 + 1));
    // The count of beats alone is drawn on each beat of a measure of 7/4, at one step of it.
    const counted = packWith({ root: [{ ...PULSE, scale: 'mod(beat.index, 2) * 0.1 + 1' }] });
    drawn.mockClear();
    warningsOf(counted);
    expect(drawn).toHaveBeenCalledTimes(states(counted) * (7 + 1));
    // The length of a beat and the tempo are the same at every step of it.
    const tempo = packWith({ root: [{ ...PULSE, scale: 'beat.bpm / 300 + beat.length / 1000' }] });
    drawn.mockClear();
    warningsOf(tempo);
    expect(drawn).toHaveBeenCalledTimes(states(tempo));
  });

  it('vary only the values of the beat a style reads', () => {
    const steps = (values: string[]) =>
      beatStepsFor(values).map(({ phase, kiai, index }) => `${phase}|${kiai}|${index}`);
    const all = beatSteps();
    expect(beatStepsFor(['beat.bpm', 'beat.length', 'combo'])).toEqual([]);
    expect(steps(['kiai'])).toEqual(['0|false|null', '0|true|null']);
    expect(steps(['beat.index'])).toEqual([0, 1, 2, 3, 4, 5, 6].map((at) => `0|false|${at}`));
    const seven = [0, 1, 2, 3, 4, 5, 6];
    expect(steps(['beat.inMeasure', 'kiai'])).toEqual(
      [false, true].flatMap((kiai) => seven.map((at) => `0|${kiai}|${at}`)),
    );
    expect(steps(['beat.phase'])).toEqual(
      all.filter((step) => !step.kiai).map((step) => `${step.phase}|false|null`),
    );
    expect(steps(['beat.phase', 'kiai'])).toEqual(
      all.map((step) => `${step.phase}|${step.kiai}|null`),
    );
    expect(steps(['beat.phase', 'beat.index', 'kiai'])).toEqual(
      all.flatMap((step) => seven.map((at) => `${step.phase}|${step.kiai}|${at}`)),
    );
  });

  it('look at a style that reads only kiai in and out of kiai', () => {
    // 20 px to the right (10 px out) in kiai only: out with the beat, not still.
    const plate = { ...PULSE, scale: 1, x: 'kiai ? 30 : 10' };
    expect(warningsOf(packWith({ root: [plate] }))[0]).toContain(
      'the rect "plate" moves past the right edge of the style\'s box (300 × 80) with the beat: at its largest (at the start of a beat in kiai in the state "start") it is drawn 10 px outside',
    );
  });

  it('look at a style that counts the beats on beats of each kind', () => {
    // A plate 280 wide in a box 300 wide, moved 20 px right on every other beat. The states of the
    // check sit on even beats, so only the steps find where it goes.
    const plate = { ...PULSE, scale: 1, x: 'mod(beat.index, 2) * 20 + 10' };
    const messages = warningsOf(packWith({ root: [plate] }));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(
      'the rect "plate" moves past the right edge of the style\'s box (300 × 80) with the beat: at its largest (at the start of a beat on beat.index 1 in the state "start") it is drawn 10 px outside',
    );
  });

  it('look at a style that counts the beats of a measure on each beat of a measure of 7/4', () => {
    // Moved 20 px right (10 px out) on one beat of a measure only: the fifth, which a measure of
    // four never has, or the last of a measure of seven.
    for (const beat of [4, 6]) {
      const plate = { ...PULSE, scale: 1, x: `beat.inMeasure == ${beat} ? 30 : 10` };
      const messages = warningsOf(packWith({ root: [plate] }));
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain(
        `the rect "plate" moves past the right edge of the style's box (300 × 80) with the beat: at its largest (at the start of a beat on beat.index ${beat} in the state "start") it is drawn 10 px outside`,
      );
    }
  });

  it('give both warnings for a shape out at every step in one state and at some steps in another', () => {
    // Low health: always 20 px out on the right. Otherwise it moves right with the beat and is out
    // for the second half of the beat only.
    const plate = {
      ...PULSE,
      scale: 1,
      x: 'hp < 0.5 ? 40 : 10 + (beat.phase ?? 0) * 40',
    };
    const messages = warningsOf(packWith({ root: [plate] }));
    expect(messages).toHaveLength(2);
    expect(messages).toContainEqual(
      expect.stringContaining(
        'is drawn 20 px past the right edge of the style\'s box (300 × 80) in the state "low-health"',
      ),
    );
    expect(messages).toContainEqual(
      expect.stringContaining(
        "moves past the right edge of the style's box (300 × 80) with the beat",
      ),
    );
  });

  it('tell shapes with no id apart, and give the farthest out of those that share a name', () => {
    // Rects with no id: the first is inside, the others 3 and 5 px past the right edge.
    const rect = (x: number) => ({
      type: 'rect',
      x,
      y: 10,
      width: 100,
      height: 60,
      fill: '#ffffff',
    });
    expect(warningsOf(packWith({ root: [rect(10), rect(203), rect(205)] }))).toEqual([
      'a rect with no id (give it one to find it) is drawn 5 px past the right edge of the style\'s box (300 × 80) in the state "start", where it can cover what is next to it. Move it in or make it smaller by 5 px or more',
    ]);
  });

  it('are the known ones, and only those, for every built-in style of the HUD', () => {
    // A pack of a set is drawn in the set's theme; any other as a folder of that one style is.
    const themes = new Map(checkedPacks().map(({ manifest, theme }) => [manifest.id, theme]));
    const found = BUILTIN_PACKS.map(({ manifest }) => manifest)
      .filter((manifest) => !isSceneType(manifest.type) && !isThumbnailType(manifest.type))
      .flatMap((manifest) => {
        const single = singlePreviewStyle({ manifest, needs: [], sha256: '0'.repeat(64) });
        const input = { ...single, theme: themes.get(manifest.id) ?? single.theme };
        return styleWarnings(input).map((warning) => `${manifest.id}: ${warning.message}`);
      });
    const known = KNOWN_STYLE_WARNINGS.map(({ pack, message }) => `${pack}: ${message}`);
    expect(found.sort()).toEqual(known.sort());
  });
});
