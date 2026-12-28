/**
 * The parts the looks of the element clips make: clips of one look share ONE part (in the player's
 * HUD and in the export's `ElementLayers`), each shows its own state when its layer is drawn, and
 * `partsOf` names the looks a time line needs, so that an edit that changes none of them keeps the
 * parts.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, NO_KEYS, defaultOptions, defaultSkinIni } from '@ord/core';
import { PerPlay, elementClipsOf, skinEnvironmentOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, PlayfieldClip } from '@ord/core/edit';
import { partsOf } from '../src/export/plan-renderer.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { clipLooks } from '../src/playback/video-look.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { keyOf } from './hud-look.ts';
import { newTimeline, withElement } from './project-fixtures.ts';
import { nextTurn } from '../../../test-support/timing.ts';

fakeTextMeasuring();

const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };

const STATE: HudState = {
  score: 0,
  combo: 12,
  maxCombo: 345,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
};

/** `timeline` with a copy of the first clip of `type` on a track of its own (the same look). */
function withCopy(timeline: EditTimeline, type: ElementClip['type']): EditTimeline {
  const copy = structuredClone(timeline) as EditTimeline;
  const track = copy.video.find((entry) =>
    entry.clips.some((clip) => clip.kind === 'element' && clip.type === type),
  )!;
  const clip = track.clips.find((entry) => entry.kind === 'element')! as ElementClip;
  copy.video.push({
    ...structuredClone(track),
    id: `${track.id}-copy`,
    group: null,
    clips: [{ ...structuredClone(clip), id: `${clip.id}-copy` }],
  });
  return copy;
}

const texts = (node: Container): string[] =>
  node instanceof Text ? [node.text] : node.children.flatMap((child) => texts(child as Container));

describe('the looks of the element clips', () => {
  it('are each once, whatever the number of clips that have them', () => {
    const timeline = newTimeline();
    const looks = clipLooks(timeline);
    const copied = clipLooks(withCopy(timeline, 'pp'));
    expect(new Set(copied.map((look) => look.look))).toEqual(
      new Set(looks.map((look) => look.look)),
    );
    expect(new Set(looks.map((look) => look.key)).size).toBe(looks.length);
  });

  it('are one for each track they are on, so that each stands in its own place in the stack', () => {
    const timeline = newTimeline();
    const looks = clipLooks(timeline);
    const copied = clipLooks(withCopy(timeline, 'pp'));
    expect(copied).toHaveLength(looks.length + 1);
    const pp = copied.filter((look) => look.type === 'pp');
    expect(pp).toHaveLength(2);
    expect(pp[0]!.look).toBe(pp[1]!.look);
    expect(pp[0]!.track).not.toBe(pp[1]!.track);
    expect(pp[0]!.key).not.toBe(pp[1]!.key);
    // A look on a track under the playfield's is behind it, whatever other tracks it is on.
    const under = structuredClone(timeline) as EditTimeline;
    const playfield = under.video.findIndex((track) =>
      track.clips.some((c) => c.kind === 'playfield'),
    );
    const copyUnder = withCopy(under, 'pp');
    const moved = copyUnder.video.pop()!;
    copyUnder.video.splice(playfield, 0, moved);
    const stacked = clipLooks(copyUnder).filter((look) => look.type === 'pp');
    expect(stacked.map((look) => look.track > playfield).sort()).toEqual([false, true]);
  });

  it('are two when a clip has another option or style, even of the same type', () => {
    const timeline = newTimeline();
    const other = withCopy(timeline, 'pp');
    const copy = elementClipsOf(other).find((clip) => clip.id.endsWith('-copy'))!;
    copy.options = { ...copy.options, showFc: false };
    expect(new Set(clipLooks(other).map((look) => look.look)).size).toBe(
      new Set(clipLooks(timeline).map((look) => look.look)).size + 1,
    );
  });
});

describe('the environment of the looks of skin elements', () => {
  /** `timeline` with the first score counter drawn in the skin `skinId` (the skin style needs it). */
  function withScoreSkin(skinId: string): EditTimeline {
    const copy = structuredClone(newTimeline()) as EditTimeline;
    const score = elementClipsOf(copy).find((clip) => clip.type === 'score')!;
    score.styleId = 'builtin:score.skin';
    score.skinId = skinId;
    score.ignoreBeatmapSkin = false;
    return copy;
  }

  it('is the one the core gives the clip: the player’s looks and the export’s parts ask the same', () => {
    const timeline = withScoreSkin('builtin:flat');
    const score = clipLooks(timeline).find((look) => look.type === 'score')!;
    expect(score.environment).toEqual({
      skinId: 'builtin:flat',
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
    });
    // A skin element with the skin and switch of the playfield takes the playfield's environment.
    const plain = newTimeline();
    const playfield = plain.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'playfield')!;
    const clean = clipLooks(plain).find((look) => look.type === 'score')!;
    expect(clean.environment).toEqual(skinEnvironmentOf((playfield as PlayfieldClip).look));
    // An element that draws no skin has none.
    expect(clipLooks(plain).find((look) => look.type === 'pp')!.environment).toBeUndefined();
  });

  it('makes the parts again when the skin an element is made with is loaded or let go of, and not for other skins', () => {
    const timeline = withScoreSkin('builtin:flat');
    const none = partsOf({ timeline, absent: new Set() });
    const gamesWith = (token: string, skin = 'builtin:flat') => ({
      skinOf: ({ skinId }: { skinId: string }) => (skinId === skin ? { token } : null),
    });
    const loaded = (token: string) => new PerPlay(gamesWith(token));
    const first = partsOf({ timeline, absent: new Set() }, loaded('a') as never);
    expect(first).not.toBe(none);
    expect(partsOf({ timeline, absent: new Set() }, loaded('b') as never)).not.toBe(first);
    expect(partsOf({ timeline, absent: new Set() }, loaded('a') as never)).toBe(first);
    // A skin only a playfield clip draws with changes no part.
    expect(
      partsOf(
        { timeline, absent: new Set() },
        new PerPlay(gamesWith('x', 'builtin:neon')) as never,
      ),
    ).toBe(none);
  });

  it('asks the renderers of an element’s own play for its skin', () => {
    const timeline = withSecondPlay(withScoreSkin('builtin:flat'));
    const parts = (first: string | null, second: string | null) => {
      const gamesWith = (token: string | null) => ({
        skinOf: () => (token === null ? null : { token }),
      });
      const games = new PerPlay(gamesWith(first), [[2, gamesWith(second)]]);
      return partsOf({ timeline, absent: new Set() }, games as never);
    };
    const [none, ofFirst] = [parts(null, null), parts('a', null)];
    expect(ofFirst).not.toBe(none);
    expect(parts(null, 'a')).toBe(none);
    for (const clip of elementClipsOf(timeline)) clip.play = 2;
    expect(parts('a', null)).toBe(parts(null, null));
    expect(parts(null, 'a')).not.toBe(parts(null, null));
  });
});

describe('two clips of one look in the export', () => {
  it('share one part, shown with the state of the layer right before it is drawn', async () => {
    // The combo counter in a style that writes its number (the skin's draws pictures).
    const base = newTimeline();
    const combo = elementClipsOf(base).find((clip) => clip.type === 'combo')!;
    combo.styleId = 'builtin:combo.small';
    combo.options = defaultOptions(BUILTIN_STYLES.get(combo.styleId)!.options);
    const timeline = withCopy(base, 'combo');
    const looks = clipLooks(timeline);
    const key = keyOf(timeline, 'combo');
    expect(new Set(looks.filter((look) => look.look === key).map((look) => look.look)).size).toBe(
      1,
    );
    const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
      looks: looks
        .filter((look) => look.type === 'combo')
        .map((look) => ({ ...look, key: look.look })),
    });
    layers.layout(FULL_HD);
    expect(layers.has(key)).toBe(true);
    // A pack's element draws once its resources (none, for this one) have settled.
    await nextTurn();
    const first = layers.show(
      key,
      { x: 100, y: 100, width: 200, height: 80 },
      'auto',
      { ...STATE, combo: 12 },
      0,
      0,
    );
    const afterFirst = texts(first.front).join('');
    const second = layers.show(
      key,
      { x: 900, y: 500, width: 200, height: 80 },
      'auto',
      { ...STATE, combo: 7 },
      0,
      0,
    );
    // One part: the holder is the same, brought to the state and the place of the last show.
    expect(second.front).toBe(first.front);
    expect(texts(second.front).join('')).not.toBe(afterFirst);
    expect(second.front.position.x).toBeCloseTo(900);
    // Shown again with the first clip's state, it draws what the first clip draws.
    const again = layers.show(
      key,
      { x: 100, y: 100, width: 200, height: 80 },
      'auto',
      { ...STATE, combo: 12 },
      0,
      0,
    );
    expect(texts(again.front).join('')).toBe(afterFirst);
    expect(again.front.position.x).toBeCloseTo(100);
    layers.destroy();
  });
});

describe('partsOf', () => {
  it('is the sorted keys of the looks of the clips, each once', () => {
    const timeline = newTimeline();
    const keys = clipLooks(timeline).map((look) => look.look);
    const expected = [...new Set(keys)].sort().join('\n');
    expect(partsOf({ timeline, absent: new Set() })).toBe(expected);
    // A copy of a clip, or the tracks in another order, make no other parts.
    expect(partsOf({ timeline: withCopy(timeline, 'pp'), absent: new Set() })).toBe(expected);
    const reversed = structuredClone(timeline) as EditTimeline;
    reversed.video.reverse();
    expect(partsOf({ timeline: reversed, absent: new Set() })).toBe(expected);
  });

  it('marks a look whose file is missing, so that the parts are made again when it comes back', () => {
    const FILE = 'a'.repeat(64);
    const { timeline } = withElement(newTimeline(), 'image', FILE);
    const present = partsOf({ timeline, absent: new Set() });
    const missing = partsOf({ timeline, absent: new Set([FILE]) });
    expect(missing).not.toBe(present);
    const lines = missing.split('\n');
    expect(lines.filter((line) => line.endsWith('!'))).toHaveLength(1);
    expect(lines.filter((line) => line.endsWith('!'))[0]).toContain(FILE);
    // The files other clips play do not matter.
    expect(partsOf({ timeline, absent: new Set(['b'.repeat(64)]) })).toBe(present);
  });

  it('changes with the style and options of a clip, not with where it is', () => {
    const timeline = newTimeline();
    const before = partsOf({ timeline, absent: new Set() });
    const moved = structuredClone(timeline) as EditTimeline;
    for (const clip of elementClipsOf(moved)) clip.transform.position.value = [10, 20];
    expect(partsOf({ timeline: moved, absent: new Set() })).toBe(before);
    const restyled = structuredClone(timeline) as EditTimeline;
    elementClipsOf(restyled).find((clip) => clip.type === 'pp')!.options = { showFc: false };
    expect(partsOf({ timeline: restyled, absent: new Set() })).not.toBe(before);
  });
});
