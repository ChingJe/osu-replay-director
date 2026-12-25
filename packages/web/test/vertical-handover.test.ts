// How the beatmap card and the elements of a vertical version come in and hand over to each other.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_PACKS,
  layoutPresetOfShape,
  sceneTimingOf,
  shapeOfLayoutPreset,
} from '@ord/core';
import type { LayoutPreset, SceneTiming } from '@ord/core';
import {
  elementClipsOf,
  framePlanAt,
  handedOver,
  onePlay,
  playfieldClipsOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip, PlayFacts, TimelineEdit } from '@ord/core/edit';
import { currentParts, newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { styleDefaultBox } from '../src/render/hud/hud-styles.ts';
import { cardLook } from '../src/scenes/scene-timing.ts';
import { askedStart } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { editContext, withElement } from './project-fixtures.ts';
import {
  DOUBLE_TIME,
  PASSED,
  cardsOf,
  edited,
  horizontal,
  vertical,
} from './vertical-opening-fixtures.ts';

const TALL = BUILTIN_LAYOUT_PRESETS.filter((preset) => shapeOfLayoutPreset(preset) === 'vertical');
/** The elements the built-in vertical layout presets put where the beatmap card stands. */
const UNDER = ['accuracy', 'combo', 'hitError', 'leaderboard', 'pp'];
/** The card is 2 s and goes over 500 ms: they start half of that before its end. */
const AFTER = 1750;
const WAY = 500;

interface Made {
  readonly project: StudioProject;
  readonly facts: PlayFacts;
}

async function made(
  was: StudioProject,
  facts: PlayFacts,
  { preset = null as LayoutPreset | null, frameMs = 1000 / 60 } = {},
): Promise<StudioProject> {
  const context = () => ({ ...editContext(facts), frameMs });
  const source = { listSkins: async () => [], prefs: () => DEFAULT_PREFS, context };
  const selected = preset && { id: 'layoutPreset:7', name: 'Tall sample' };
  const { start } = await askedStart(source, was.layoutPresetId, selected, async () => preset);
  await start.prepare();
  return start.make(was)!.project;
}

const cardOf = (timeline: EditTimeline) => cardsOf(timeline, 'beatmapCard')[0]!;

const wayIn = (timeline: EditTimeline, id: string) =>
  timeline.video
    .flatMap((track) => track.transitions)
    .find(({ at }) => at.edge === 'start' && at.clip === id);

/** The elements on screen at some time of the first 2.5 s, by whether they start the video. */
function openingElements(timeline: EditTimeline) {
  const shown = elementClipsOf(timeline).filter((clip) => !clip.disabled && clip.start < 2500);
  return {
    atStart: shown.filter((clip) => clip.start === 0),
    later: shown.filter((clip) => clip.start > 0),
  };
}

/** The card's own fade, which its style does on top of the clip's. */
function ownFade(timeline: EditTimeline, sceneTime: number, duration: number): number {
  const { styleId } = cardOf(timeline);
  const { manifest } = BUILTIN_PACKS.find((each) => each.manifest.id === styleId)!;
  const { in: inMs, out: outMs } = sceneTimingOf({
    ...manifest,
    scene: manifest.scene as SceneTiming,
  });
  return cardLook({ inMs, outMs }, sceneTime, duration).alpha;
}

/** How opaque the card and each element are in the frame at `time`. */
function opacities(timeline: EditTimeline, facts: PlayFacts, frameMs: number, time: number) {
  const input = {
    timeline,
    facts: onePlay(facts),
    frameMs,
    offline: new Map(),
    resolvedRects: new Map(),
  };
  const elements = new Map<string, number>();
  let card = 0;
  for (const layer of framePlanAt(input, time, time).layers) {
    if (layer.kind === 'element') elements.set(layer.clipId, layer.placement.opacity);
    if (layer.kind === 'scene') {
      const fade = ownFade(timeline, layer.sceneTime, layer.sceneDuration);
      card = layer.placement.opacity * fade;
    }
  }
  return { card, elements };
}

/** From the first frame to 2.5 s: no two layers of text at once, and no long stretch of neither. */
function expectCrossOver({ project, facts }: Made, frameMs: number, under: ElementClip[]) {
  let seen = 0;
  let neither = 0;
  for (let frame = 0; frame * frameMs <= 2500; frame++) {
    const { card, elements } = opacities(project.timeline, facts, frameMs, frame * frameMs);
    for (const { id, type } of under) {
      const element = elements.get(id) ?? 0;
      seen = Math.max(seen, element);
      expect(Math.min(card, element), `${type} at frame ${frame}`).toBeLessThanOrEqual(0.2);
    }
    const nearly = under.every(({ id }) => (elements.get(id) ?? 0) < 0.1) && card < 0.1;
    // The first frames of the video have nothing yet.
    neither = nearly && frame * frameMs > WAY ? neither + frameMs : 0;
    expect(neither, `nothing to read at frame ${frame}`).toBeLessThanOrEqual(150);
  }
  expect(seen).toBe(1);
}

function expectHandsOver({ project, facts }: Made, frameMs = 1000 / 60): void {
  const { timeline } = project;
  const card = cardOf(timeline);
  expect(wayIn(timeline, card.id)).toMatchObject({ kind: 'crossDissolve', durationMs: WAY });
  const { atStart, later } = openingElements(timeline);
  expect(later.map(({ type }) => type).sort()).toEqual(UNDER);
  expect(atStart.map(({ type }) => type)).toEqual(
    expect.arrayContaining(['health', 'judgements', 'keys', 'strainGraph', 'playerInfo']),
  );
  const [play] = playfieldClipsOf(timeline);
  const from = Math.round(AFTER / frameMs) * frameMs;
  for (const clip of later) {
    expect(clip.start, clip.type).toBeCloseTo(from, 6);
    expect(wayIn(timeline, clip.id), clip.type).toMatchObject({
      kind: 'crossDissolve',
      durationMs: WAY,
    });
    // It reads the replay where the play is then.
    expect(clip.replay!.inPoint).toBeCloseTo(play!.inPoint + clip.start * timeline.clockRate, 3);
  }
  for (let frame = 0; frame * frameMs < WAY; frame++) {
    const shown = opacities(timeline, facts, frameMs, frame * frameMs);
    for (const clip of atStart) {
      // Skin-placed buttons and countdowns come only when their moment does.
      const element = shown.elements.get(clip.id);
      if (element !== undefined) expect(element, clip.type).toBeCloseTo(shown.card, 9);
    }
  }
  expectCrossOver({ project, facts }, frameMs, later);
}

describe.each(TALL.map((preset) => [preset.name, preset.name] as const))(
  'the opening of a vertical version in %s',
  (_, name) => {
    it('brings the card in as the elements and hands over to those under it', async () => {
      const facts = PASSED;
      expectHandsOver({ project: await vertical(horizontal(facts), facts, name), facts });
    });
  },
);

describe('the handover', () => {
  it('has its times at any speed and frame rate', async () => {
    for (const [facts, frameMs] of [
      [DOUBLE_TIME, 1000 / 60],
      [DOUBLE_TIME, 1000 / 30],
    ] as const) {
      const project = await made(horizontal(facts), facts, { frameMs });
      expectHandsOver({ project, facts }, frameMs);
    }
  });

  it('changes nothing when done again', async () => {
    const { timeline } = await vertical(horizontal(PASSED), PASSED);
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    const again = handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
    expect(again).toEqual(timeline);
  });

  it('goes by every built-in plate under a card in another style', async () => {
    const project = fromStart(await vertical(horizontal(PASSED), PASSED));
    const timeline = structuredClone(project.timeline);
    cardOf(timeline).styleId = 'sample:beatmapCard.own';
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    const after = handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
    expect(
      openingElements(after)
        .later.map(({ type }) => type)
        .sort(),
    ).toEqual(UNDER);
  });

  it('adds no way in for the card when no element has one', async () => {
    const project = fromStart(await vertical(horizontal(PASSED), PASSED));
    const timeline = structuredClone(project.timeline);
    for (const track of timeline.video) {
      track.transitions = track.transitions.filter(({ at }) => at.edge !== 'start');
    }
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    const after = handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
    expect(wayIn(after, cardOf(after).id)).toBeUndefined();
    expect(
      openingElements(after)
        .later.map(({ type }) => type)
        .sort(),
    ).toEqual(UNDER);
  });

  it('moves no element that is off, locked, too short to move, or the user’s own', async () => {
    const project = fromStart(await vertical(horizontal(PASSED), PASSED));
    const added = withElement(project.timeline, 'text');
    const { timeline } = added;
    const trackOf = (type: string) =>
      timeline.video.find((track) =>
        track.clips.some((clip) => clip.kind === 'element' && clip.type === type),
      )!;
    const clipOf = (type: string) => elementClipsOf(timeline).find((clip) => clip.type === type)!;
    clipOf('text').transform.rect = { x: 300, y: 1300, width: 400, height: 100 };
    clipOf('combo').disabled = true;
    clipOf('accuracy').duration = AFTER + 50;
    trackOf('pp').locked = true;
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    const after = handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
    const moved = elementClipsOf(after).filter((clip) => clip.start > 0);
    expect(moved.map(({ type }) => type).sort()).toEqual(['hitError', 'leaderboard']);
  });

  it('goes by where a moved or smaller element is drawn', async () => {
    const project = fromStart(await vertical(horizontal(PASSED), PASSED));
    const timeline = structuredClone(project.timeline);
    const clipOf = (type: string) => elementClipsOf(timeline).find((clip) => clip.type === type)!;
    // Out from under the card, and in under it.
    clipOf('combo').transform.position.value = [0, -600];
    clipOf('health').transform.position.value = [0, 900];
    // Its box reaches 6 px in from the card's side, which hides nothing.
    clipOf('judgements').transform.position.value = [198 - 176, 0];
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    const after = handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
    const moved = elementClipsOf(after).filter((clip) => clip.start > 0);
    expect(moved.map(({ type }) => type).sort()).toEqual(
      ['accuracy', 'health', 'hitError', 'leaderboard', 'pp'].sort(),
    );
  });

  /** The opening as it is before the handover, with `change` made to it, handed over. */
  async function handedOverAfter(change: (timeline: EditTimeline) => void): Promise<EditTimeline> {
    const project = fromStart(await vertical(horizontal(PASSED), PASSED));
    const timeline = structuredClone(project.timeline);
    change(timeline);
    const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
    return handedOver(timeline, editContext(PASSED), cardOf(timeline).id, boxOf);
  }
  const laterTypes = (timeline: EditTimeline) =>
    openingElements(timeline)
      .later.map(({ type }) => type)
      .sort();

  it('keeps a Cross Dissolve the card starts with', async () => {
    const after = await handedOverAfter((timeline) => {
      wayIn(timeline, cardOf(timeline).id)!.durationMs = 800;
    });
    expect(wayIn(after, cardOf(after).id)).toMatchObject({ durationMs: 800 });
  });

  it('gives the card the longest way in an element has', async () => {
    const after = await handedOverAfter((timeline) => {
      const card = cardOf(timeline).id;
      for (const track of timeline.video) {
        track.transitions = track.transitions.filter(
          ({ at }) => at.edge !== 'start' || at.clip !== card,
        );
      }
      const health = elementClipsOf(timeline).find(({ type }) => type === 'health')!;
      wayIn(timeline, health.id)!.durationMs = 800;
    });
    expect(wayIn(after, cardOf(after).id)).toMatchObject({ durationMs: 800 });
  });

  it.each<[string, [number, number], number, string[]]>([
    ['moved off them', [0, -700], 1, []],
    ['made half the size', [0, 0], 0.5, ['hitError']],
  ])('goes by where a card %s is', async (_case, position, scale, under) => {
    const after = await handedOverAfter((timeline) => {
      cardOf(timeline).transform.position.value = position;
      cardOf(timeline).transform.scale.value = scale;
    });
    expect(laterTypes(after)).toEqual(under);
  });

  it.each([
    [1000, [...UNDER, 'health'].sort()],
    [5000, UNDER],
  ])('takes what is keyed onto the card at %i ms', async (at, under) => {
    const after = await handedOverAfter((timeline) => {
      const health = elementClipsOf(timeline).find(({ type }) => type === 'health')!;
      health.transform.position.keys = [
        { id: 'away', at: 0, value: [0, 0], curve: 'hold' },
        { id: 'there', at, value: [0, 900], curve: 'hold' },
      ];
    });
    expect(laterTypes(after)).toEqual(under);
  });

  it('goes by the card’s own fade when no transition ends it', async () => {
    const after = await handedOverAfter((timeline) => {
      const card = cardOf(timeline);
      card.fadeOutMs = WAY;
      for (const track of timeline.video) {
        track.transitions = track.transitions.filter(
          ({ at }) => at.edge !== 'end' || at.clip !== card.id,
        );
      }
    });
    expect(laterTypes(after)).toEqual(UNDER);
    for (const clip of openingElements(after).later) {
      expect(clip.start, clip.type).toBeCloseTo(AFTER, 6);
      expect(wayIn(after, clip.id), clip.type).toMatchObject({ durationMs: WAY });
    }
  });

  const cardEdit = (edit: (card: string) => TimelineEdit) => {
    const was = horizontal(PASSED);
    return edited(was, PASSED, edit(cardOf(was.timeline).id));
  };

  it.each<[string, (card: string) => TimelineEdit]>([
    ['deleted', (card) => ({ op: 'delete', clips: [card], alone: false })],
    ['switched off', (card) => ({ op: 'setEnabled', clips: [card], enabled: false, alone: false })],
  ])('leaves every element at the start with the card %s', async (_case, edit) => {
    const { timeline } = await vertical(cardEdit(edit), PASSED);
    expect(openingElements(timeline).later).toEqual([]);
  });

  it('cuts to the elements under a card that cuts away', async () => {
    const was = structuredClone(horizontal(PASSED));
    const id = cardOf(was.timeline).id;
    for (const track of was.timeline.video) {
      track.transitions = track.transitions.filter(
        ({ at }) => !(at.edge === 'end' && at.clip === id),
      );
    }
    const { timeline } = await vertical(was, PASSED);
    const { later } = openingElements(timeline);
    expect(later.map(({ type }) => type).sort()).toEqual(UNDER);
    for (const clip of later) {
      expect(clip.start, clip.type).toBeCloseTo(2000, 6);
      expect(wayIn(timeline, clip.id), clip.type).toBeUndefined();
    }
  });
});

/** `project` with every element from the video's start again, as it was before the handover. */
function fromStart(project: StudioProject): StudioProject {
  const changed = structuredClone(project);
  for (const clip of elementClipsOf(changed.timeline)) {
    if (clip.start === 0) continue;
    clip.duration += clip.start;
    clip.replay!.inPoint -= clip.start * changed.timeline.clockRate;
    clip.start = 0;
  }
  return changed;
}

const partsOf = (project: StudioProject) =>
  currentParts({
    project,
    prefs: DEFAULT_PREFS,
    rules: { base: LONG_INTRO_RULES, failed: false },
    frameMs: 1000 / 60,
    skinName: null,
    skinNameOf: () => null,
  });

/** `project` saved as a vertical layout preset, as `Save as…` does. */
function savedFrom(project: StudioProject): LayoutPreset {
  const preset = newLayoutPreset('Tall sample', partsOf(project), '1.0.0', null);
  return layoutPresetOfShape(preset, 'vertical');
}

describe('a layout preset saved from a vertical version', () => {
  const longer: PlayFacts = {
    ...DOUBLE_TIME,
    play: { ...DOUBLE_TIME.play, end: 60_000 },
    decidedAt: 57_000,
  };

  it.each(TALL.map((preset) => [preset.name, preset.name] as const))(
    'opens another replay the same way (%s)',
    async (_, name) => {
      const preset = savedFrom(await vertical(horizontal(PASSED), PASSED, name));
      const project = await made(horizontal(longer), longer, { preset });
      expectHandsOver({ project, facts: longer });
    },
  );

  it('is handed over too when it has every element from the start', async () => {
    const preset = savedFrom(fromStart(await vertical(horizontal(PASSED), PASSED)));
    const project = await made(horizontal(longer), longer, { preset });
    expectHandsOver({ project, facts: longer });
  });
});

/** `project` with scale keys on its combo counter at 5 and 6 s of the video, or at `at`. */
function keyed(project: StudioProject, at = [5000, 6000]): StudioProject {
  const changed = structuredClone(project);
  const combo = elementClipsOf(changed.timeline).find(({ type }) => type === 'combo')!;
  combo.transform.scale.keys = at.map((ms, n) => ({
    id: `key-${n}`,
    at: ms - combo.start,
    value: 1 + n,
    curve: 'hold',
  }));
  return changed;
}

/** When the scale of the combo counter has its keys, video ms. */
function keyedAt(timeline: EditTimeline): number[] {
  const combo = elementClipsOf(timeline).find(({ type }) => type === 'combo')!;
  return combo.transform.scale.keys.map(({ at }) => combo.start + at);
}

describe('the keys of a saved vertical layout', () => {
  const remade = async (was: StudioProject): Promise<StudioProject> =>
    made(horizontal(PASSED), PASSED, { preset: savedFrom(was) });

  it('stay at their moments of the play, however often it is saved and used', async () => {
    const first = await remade(keyed(await vertical(horizontal(PASSED), PASSED)));
    expect(keyedAt(first.timeline)).toEqual([5000, 6000]);
    expect(keyedAt((await remade(first)).timeline)).toEqual([5000, 6000]);
  });

  // As trimming leaves it: the key keeps its time and still shapes the values after it.
  it('keep a key from before the element’s start', async () => {
    const early = keyed(fromStart(await vertical(horizontal(PASSED), PASSED)), [500, 6000]);
    const first = await remade(early);
    expect(keyedAt(first.timeline)).toEqual([500, 6000]);
    expect(keyedAt((await remade(first)).timeline)).toEqual([500, 6000]);
  });

  it('stay where they are under a horizontal layout saved with a shorter opening', () => {
    const long = keyed(horizontal(PASSED));
    const [playerCard] = cardsOf(long.timeline, 'playerCard');
    const cut: TimelineEdit = { op: 'rippleDelete', clips: [playerCard!.id], alone: false };
    const short = edited(long, PASSED, cut);
    const startOf = (project: StudioProject) => playfieldClipsOf(project.timeline)[0]!.start;
    expect(startOf(long) - startOf(short)).toBe(5000);
    const on = { skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
    const { timeline } = withPreset({ parts: partsOf(short) }, long, on);
    expect(keyedAt(timeline)).toEqual(keyedAt(long.timeline));
  });

  it('stay there when a layout with elements from the video’s start is applied', async () => {
    const project = await vertical(horizontal(PASSED), PASSED);
    const { parts } = savedFrom(keyed(fromStart(project)));
    const on = { skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
    const { timeline } = withPreset({ shape: 'vertical', parts }, project, on);
    expect(keyedAt(timeline)).toEqual([5000, 6000]);
  });
});

it('leaves the saved layout itself as it was when it is applied', async () => {
  const project = await vertical(horizontal(PASSED), PASSED);
  const { parts } = savedFrom(keyed(fromStart(project)));
  const before = JSON.stringify(parts);
  const on = { skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
  withPreset({ shape: 'vertical', parts }, project, on);
  expect(JSON.stringify(parts)).toBe(before);
});

describe('the keys of a layout applied to a horizontal video', () => {
  it('count from the start of a clip the user trimmed, as Paste Attributes does', () => {
    const saved = keyed(horizontal(PASSED), [10_000, 10_300]);
    const was = horizontal(PASSED);
    const combo = elementClipsOf(was.timeline).find(({ type }) => type === 'combo')!;
    expect(combo.start).toBe(10_000);
    const clips = [combo.id];
    const trimmed = edited(was, PASSED, {
      op: 'trim',
      clips,
      edge: 'start',
      to: 15_000,
      alone: true,
    });
    const on = { skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
    const { timeline } = withPreset({ parts: partsOf(saved) }, trimmed, on);
    expect(keyedAt(timeline).map(Math.round)).toEqual([15_000, 15_300]);
  });
});

describe('what a new vertical version still does', () => {
  it('takes no element away when another vertical layout preset is applied', async () => {
    const first = await vertical(horizontal(PASSED), PASSED);
    const types = (timeline: EditTimeline) =>
      elementClipsOf(timeline)
        .filter((clip) => !clip.disabled)
        .map(({ type }) => type)
        .sort();
    for (const preset of TALL) {
      const { tracks, scenes } = preset.parts;
      const { timeline } = withPreset({ shape: 'vertical', parts: { tracks, scenes } }, first, {
        skins: [],
        prefs: DEFAULT_PREFS,
        context: editContext(PASSED),
      });
      expect(types(timeline), preset.name).toEqual(types(first.timeline));
      // The clips keep their times and their way in.
      const { later } = openingElements(timeline);
      expect(later.map(({ type }) => type).sort(), preset.name).toEqual(UNDER);
      for (const clip of later) {
        expect(clip.start, clip.type).toBeCloseTo(AFTER, 6);
        expect(wayIn(timeline, clip.id), clip.type).toMatchObject({ durationMs: WAY });
      }
    }
  });

  it.each([1000, 1800, 5000])('starts the video at %i ms', async (at) => {
    const first = await vertical(horizontal(PASSED), PASSED);
    const { timeline } = edited(first, PASSED, { op: 'startVideoAt', at });
    expect(elementClipsOf(timeline).map(({ type }) => type)).toEqual(expect.arrayContaining(UNDER));
    for (const clip of elementClipsOf(timeline)) {
      if (UNDER.includes(clip.type)) {
        expect(clip.start, clip.type).toBeCloseTo(Math.max(0, AFTER - at), 3);
      }
    }
  });

  it('ends where End here puts it', async () => {
    const first = await vertical(horizontal(PASSED), PASSED);
    const { timeline } = edited(first, PASSED, { op: 'endVideoAt', at: 10_000 });
    expect(cardsOf(timeline, 'results')[0]!.start).toBeCloseTo(10_000, 3);
    const under = elementClipsOf(timeline).filter(({ type }) => UNDER.includes(type));
    expect(under).toHaveLength(UNDER.length);
    for (const clip of under) {
      expect(clip.start + clip.duration).toBeCloseTo(timelineEnd(timeline), 3);
    }
  });
});
