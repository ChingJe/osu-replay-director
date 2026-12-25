// The frame plan over the time lines `buildEditTimeline` makes: every frame plans, every element
// layer points at a play layer.
import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { FACTS, facts } from './edit-fixtures.ts';
import { FRAME, input } from './edit-plan-fixtures.ts';

/** The box of an element whose clip leaves it to the style. */
const DEFAULT_BOX: LayoutRect = { x: 100, y: 100, width: 320, height: 180 };

function built(playFacts = FACTS) {
  const timeline = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: playFacts,
  });
  const resolvedRects = new Map<string, LayoutRect>();
  for (const clip of elementClipsOf(timeline)) {
    resolvedRects.set(lookKey(clip), clip.transform.rect ?? DEFAULT_BOX);
  }
  resolvedRects.set('playfield', { x: 480, y: 0, width: 960, height: 1080 });
  return input(timeline, { facts: onePlay(playFacts), resolvedRects });
}

describe('framePlanAt over a built time line', () => {
  for (const [name, playFacts] of [
    ['a clear', FACTS],
    ['a fail', facts({ failTime: 30_000 })],
    ['double time', facts({ clockRate: 1.5 })],
  ] as const) {
    it(`plans every frame of ${name}`, () => {
      const value = built(playFacts);
      const end = Math.max(
        ...value.timeline.video
          .flatMap((track) => track.clips)
          .map((clip) => clipEnd(clip, value.timeline.clockRate)),
      );
      let plays = 0;
      for (let t = 0; t < end + 500; t += FRAME * 7) {
        const plan = framePlanAt(value, t, t);
        expect(plan.durationMs).toBeGreaterThanOrEqual(end);
        for (const layer of plan.layers) {
          if (layer.kind === 'play') plays++;
          if (layer.kind !== 'element' || layer.data.kind !== 'replay') continue;
          // The HUD reads the session the playfield does, at the same time.
          const { session, time } = layer.data;
          const same = plan.layers.find(
            (entry) => entry.kind === 'play' && entry.session === session,
          );
          if (same?.kind === 'play') expect(same.time).toBe(time);
        }
      }
      expect(plays).toBeGreaterThan(0);
    });
  }

  it('draws the cards, the play and the failure effect, each from its own track', () => {
    const value = built(facts({ failTime: 30_000 }));
    const kindsOf = (id: string) => {
      const index = value.timeline.video.findIndex((track) => track.id === id);
      const seen = new Set<string>();
      for (const clip of value.timeline.video[index]!.clips) {
        const t = clip.start + 1;
        for (const layer of framePlanAt(value, t, t).layers) {
          // The dip to black on a card's start is a cover of its track.
          if (layer.track === index && layer.kind !== 'cover') seen.add(layer.kind);
        }
      }
      return [...seen].sort();
    };
    expect(kindsOf('playfield')).toEqual(['fail', 'play']);
    expect(kindsOf('cards')).toEqual(['scene']);
    // The background under each of them is a layer of its own, on the track below.
    const t = 1;
    expect(framePlanAt(value, t, t).layers[0]).toMatchObject({ kind: 'background', track: 0 });
  });

  it('draws the HUD with the playfield hidden', () => {
    const value = built();
    value.timeline.video.find((track) => track.id === 'playfield')!.disabled = true;
    const layers = framePlanAt(value, 30_000, 30_000).layers;
    expect(layers.some((layer) => layer.kind === 'play')).toBe(false);
    expect(layers.some((layer) => layer.kind === 'background')).toBe(true);
    const hud = layers.filter((layer) => layer.kind === 'element' && layer.data.kind === 'replay');
    expect(hud.length).toBeGreaterThan(0);
  });

  it('plans the same twice', () => {
    const value = built();
    expect(framePlanAt(value, 12_345, 12_345)).toStrictEqual(framePlanAt(value, 12_345, 12_345));
  });
});
