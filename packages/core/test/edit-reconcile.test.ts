import { describe, expect, it } from 'vitest';
import { applyTimelineRules, timelineRulesOf } from '../src/edit/apply-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { ALWAYS_SEEN } from '../src/edit/appearance.ts';
import {
  layoutAfterClipsLeft,
  placeElementClip,
  reconcileElementClips,
} from '../src/edit/reconcile.ts';
import { checkTimelineRules, DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { FACTS, addedElement } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';

const rules = (): TimelineRules => structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
/** Rules with the song's preview under the intro cards, which the default has not. */
const previewRules = (): TimelineRules => ({
  ...rules(),
  intro: { ...rules().intro, music: 'preview' },
});

function build(layout: VideoLayout, base: TimelineRules = rules()): EditTimeline {
  return buildEditTimeline({ rules: base, layout, tracks: null, facts: FACTS });
}

function valid(timeline: EditTimeline, layout: VideoLayout): void {
  expect(editTimelineProblem(timeline, { layout, assets: [] })).toBeNull();
}

const elementClips = (timeline: EditTimeline, elementId: string): ElementClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === elementId,
    ),
  );

function withElement(
  layout: VideoLayout,
  ...added: ReturnType<typeof addedElement>[]
): VideoLayout {
  return { ...layout, elements: [...layout.elements, ...added] };
}

describe('reconcileElementClips', () => {
  it('puts a new track by what it is: the user’s over the cards, a widget under them, a backdrop under the playfield', () => {
    const before = defaultLayout();
    const timeline = build(before);
    const pp = before.elements.find((e) => e.id === 'pp')!;
    const layout: VideoLayout = {
      ...before,
      elements: [
        addedElement('custom-back', 'image', { scenes: ['gameplay'] }),
        ...before.elements,
        { ...pp, id: 'pp-2' },
        addedElement('custom-text', 'text', { scenes: ['gameplay'] }),
      ],
    };
    const next = reconcileElementClips(timeline, layout, before, ALWAYS_SEEN);
    valid(next, layout);
    const ids = next.video.map((track) =>
      track.clips.some((c) => c.kind === 'element')
        ? (track.clips[0] as ElementClip).elementId
        : track.id,
    );
    expect(ids.indexOf('custom-back')).toBe(ids.indexOf('playfield') - 1);
    expect(ids.indexOf('pp-2')).toBeLessThan(ids.indexOf('cards'));
    expect(ids.indexOf('pp-2')).toBeGreaterThan(ids.indexOf('playfield'));
    expect(ids.indexOf('custom-text')).toBeGreaterThan(ids.indexOf('cards'));
  });

  it('gives an element added to the layout a track with a clip in each of its scenes', () => {
    const before = defaultLayout();
    const timeline = build(before);
    const layout = withElement(before, addedElement('custom-1', 'text', { scenes: ['gameplay'] }));
    const next = reconcileElementClips(timeline, layout, before, ALWAYS_SEEN);
    valid(next, layout);
    const clips = elementClips(next, 'custom-1');
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ replay: { inPoint: 1000 }, disabled: false });
    expect(timeline.video.length + 1).toBeGreaterThanOrEqual(next.video.length);
  });

  it('does not change the input', () => {
    const before = defaultLayout();
    const timeline = build(before);
    const copy = JSON.stringify(timeline);
    reconcileElementClips(
      timeline,
      withElement(before, addedElement('custom-1', 'text')),
      before,
      ALWAYS_SEEN,
    );
    expect(JSON.stringify(timeline)).toBe(copy);
  });

  it('adds the sound and link of a video element that mixes its sound in', () => {
    const before = defaultLayout();
    const layout = withElement(
      before,
      addedElement('custom-v', 'video', { options: { audio: 'mix' } }),
    );
    const next = reconcileElementClips(build(before), layout, before, ALWAYS_SEEN);
    valid(next, layout);
    const sound = next.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'media' && clip.source.kind === 'element');
    expect(sound).toBeDefined();
    const [video] = elementClips(next, 'custom-v');
    expect(
      next.links.some((link) => link.clips.includes(video!.id) && link.clips.includes(sound!.id)),
    ).toBe(true);
    // Turning the sound off takes it out again, with its track and link.
    const quiet = withElement(
      before,
      addedElement('custom-v', 'video', { options: { audio: 'none' } }),
    );
    const silent = reconcileElementClips(next, quiet, layout, ALWAYS_SEEN);
    valid(silent, quiet);
    expect(silent.links.some((link) => link.clips.includes(video!.id))).toBe(false);
    expect(silent.audio.length).toBe(next.audio.length - 1);
  });

  it('puts a video element on one clip of the video’s length, with its linked sound in step', () => {
    const before = defaultLayout();
    const layout = withElement(
      before,
      addedElement('custom-v', 'video', { options: { audio: 'mix', loop: false } }),
    );
    const covering = reconcileElementClips(build(before), layout, before, ALWAYS_SEEN);
    // A second clip of the element, with a sound of its own (a layout with the element in
    // scenes that do not touch makes such pairs).
    const first = elementClips(covering, 'custom-v')[0]!;
    const track = covering.video.find((t) => t.clips.includes(first))!;
    track.clips.push({ ...structuredClone(first), id: 'extra', start: first.start + 90_000 });
    const link = covering.links.find((l) => l.clips.includes(first.id))!;
    const soundId = link.clips.find((id) => id !== first.id)!;
    const soundTrack = covering.audio.find((t) => t.clips.some((c) => c.id === soundId))!;
    soundTrack.clips.push({
      ...structuredClone(soundTrack.clips.find((c) => c.id === soundId)!),
      id: 'extra-sound',
      start: first.start + 90_000,
    });
    covering.links.push({ ...link, id: 'extra-link', clips: ['extra', 'extra-sound'] });
    expect(elementClips(covering, 'custom-v')).toHaveLength(2);
    const next = placeElementClip(covering, 'custom-v', 12_345, 4_000);
    valid(next, layout);
    const clips = elementClips(next, 'custom-v');
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ start: 12_345, duration: 4_000, replay: null });
    expect(clips[0]!.media.inPoint).toBe(0);
    const sounds = next.audio.flatMap((track) => track.clips);
    const sound = sounds.find((clip) => clip.kind === 'media' && clip.source.kind === 'element');
    expect(sound).toMatchObject({ start: 12_345, duration: 4_000, inPoint: 0 });
    // One link joins them, and no sound is left over from the other clips.
    const links = next.links.filter((link) => link.clips.includes(clips[0]!.id));
    expect(links).toEqual([expect.objectContaining({ clips: [clips[0]!.id, sound!.id].sort() })]);
    expect(
      sounds.filter((clip) => clip.kind === 'media' && clip.source.kind === 'element'),
    ).toHaveLength(1);
    // The input is left as it was.
    expect(elementClips(covering, 'custom-v')).toHaveLength(2);
  });

  it('puts a video element without sound on one clip, and leaves a time line without it alone', () => {
    const before = defaultLayout();
    const layout = withElement(before, addedElement('custom-v', 'video', { options: {} }));
    const covering = reconcileElementClips(build(before), layout, before, ALWAYS_SEEN);
    const next = placeElementClip(covering, 'custom-v', 0, 100);
    expect(elementClips(next, 'custom-v')).toHaveLength(1);
    expect(next.links).toEqual(covering.links);
    expect(placeElementClip(covering, 'nothing', 0, 100)).toEqual(covering);
  });

  it('disables the clips of an element hidden, and enables them when it shows again', () => {
    const base = withElement(defaultLayout(), addedElement('custom-1', 'text'));
    const timeline = build(base);
    const hidden = {
      ...base,
      elements: base.elements.map((e) => (e.id === 'custom-1' ? { ...e, visible: false } : e)),
    };
    const off = reconcileElementClips(timeline, hidden, base, ALWAYS_SEEN);
    expect(elementClips(off, 'custom-1').every((clip) => clip.disabled)).toBe(true);
    const on = reconcileElementClips(off, base, hidden, ALWAYS_SEEN);
    expect(elementClips(on, 'custom-1').every((clip) => !clip.disabled)).toBe(true);
    valid(on, base);
  });

  it('carries a moved element into its clips unless the property is keyed', () => {
    const base = withElement(defaultLayout(), addedElement('custom-1', 'text'));
    const timeline = build(base);
    const [clip] = elementClips(timeline, 'custom-1');
    // Key the opacity of the clip: the layout's opacity no longer reaches it.
    const keyed = structuredClone(timeline);
    const place = clipPlaces(keyed).get(clip!.id)!.clip as ElementClip;
    place.transform.opacity = {
      value: 1,
      keys: [{ id: 'k1', at: 0, value: 0.4, curve: [0, 0, 1, 1] }],
    };
    const moved = {
      ...base,
      elements: base.elements.map((e) =>
        e.id === 'custom-1'
          ? { ...e, rect: { x: 7, y: 8, width: 100, height: 50 }, rotation: 30, opacity: 0.5 }
          : e,
      ),
    };
    const next = reconcileElementClips(keyed, moved, base, ALWAYS_SEEN);
    const [after] = elementClips(next, 'custom-1');
    expect(after!.transform.rect).toEqual({ x: 7, y: 8, width: 100, height: 50 });
    expect(after!.transform.rotation.value).toBe(30);
    expect(after!.transform.opacity.value).toBe(1);
    expect(after!.transform.opacity.keys).toHaveLength(1);
    valid(next, moved);
  });

  it('moves the playfield into the playfield clips', () => {
    const base = defaultLayout();
    const timeline = build(base);
    const moved = {
      ...base,
      elements: base.elements.map((e) =>
        e.type === 'playfield' ? { ...e, rect: { x: 10, y: 20, width: 800, height: 600 } } : e,
      ),
    };
    const next = reconcileElementClips(timeline, moved, base, ALWAYS_SEEN);
    const gameplay = next.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield');
    expect(gameplay!.transform.rect).toEqual({ x: 10, y: 20, width: 800, height: 600 });
  });

  it('removes the clips, sound, link and track of an element the layout lost', () => {
    const base = withElement(
      defaultLayout(),
      addedElement('custom-v', 'video', { options: { audio: 'mix' } }),
    );
    const timeline = build(base);
    const layout = defaultLayout();
    const next = reconcileElementClips(timeline, layout, base, ALWAYS_SEEN);
    valid(next, layout);
    expect(elementClips(next, 'custom-v')).toHaveLength(0);
    expect(next.video.length).toBeLessThan(timeline.video.length);
    expect(next.audio.length).toBeLessThan(timeline.audio.length);
    expect(next.links.length).toBeLessThan(timeline.links.length);
  });
});

describe('reconcileElementClips after the user edited the time line', () => {
  const moveOther = (layout: VideoLayout): VideoLayout => ({
    ...layout,
    elements: layout.elements.map((e) =>
      e.id === 'custom-other' ? { ...e, rect: { x: 5, y: 5, width: 50, height: 50 } } : e,
    ),
  });
  const base = withElement(
    defaultLayout(),
    addedElement('custom-v', 'video', { options: { audio: 'mix' } }),
    addedElement('custom-other', 'text'),
  );

  it('does not give an element whose clips were all deleted new clips', () => {
    const timeline = build(base);
    const stripped = structuredClone(timeline);
    for (const track of stripped.video) {
      track.clips = track.clips.filter(
        (clip) => !(clip.kind === 'element' && clip.elementId === 'custom-other'),
      );
    }
    const next = reconcileElementClips(stripped, moveOther(base), base, ALWAYS_SEEN);
    expect(elementClips(next, 'custom-other')).toHaveLength(0);
  });

  it('does not bring back a video element’s sound that was deleted', () => {
    const timeline = build(base);
    const silent = structuredClone(timeline);
    const sounds = new Set(
      silent.audio
        .flatMap((track) => track.clips)
        .filter((clip) => clip.kind === 'media')
        .map((clip) => clip.id),
    );
    silent.audio = silent.audio.filter((track) => !track.clips.some((c) => sounds.has(c.id)));
    silent.links = silent.links.filter((link) => !link.clips.some((id) => sounds.has(id)));
    const next = reconcileElementClips(silent, moveOther(base), base, ALWAYS_SEEN);
    expect(next.audio).toHaveLength(silent.audio.length);
    expect(next.links).toHaveLength(silent.links.length);
    valid(next, base);
  });

  it('keeps the box a clip was given on the time line when other elements change', () => {
    const timeline = build(base);
    const edited = structuredClone(timeline);
    const [clip] = elementClips(edited, 'custom-v');
    clip!.transform.rect = { x: 1, y: 2, width: 3, height: 4 };
    const next = reconcileElementClips(edited, moveOther(base), base, ALWAYS_SEEN);
    expect(elementClips(next, 'custom-v')[0]!.transform.rect).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
  });

  it('puts a new element only over the cards that are on', () => {
    const before = defaultLayout();
    const off = structuredClone(build(before));
    const card = off.video.flatMap((t) => t.clips).find((c) => c.id === 'player-card')!;
    card.disabled = true;
    const layout = withElement(
      before,
      addedElement('custom-1', 'text', { scenes: ['playerCard'] }),
    );
    expect(
      elementClips(reconcileElementClips(off, layout, before, ALWAYS_SEEN), 'custom-1'),
    ).toHaveLength(0);
  });
});

describe('applyTimelineRules', () => {
  const layout = defaultLayout();
  const sceneLength = (timeline: EditTimeline, id: string): number =>
    (
      timeline.video.flatMap((track) => track.clips).find((c) => c.id === id) as {
        duration: number;
      }
    ).duration;

  it('lengthens and shortens cards, moving what follows with its sound', () => {
    const timeline = build(layout);
    const longer = rules();
    longer.intro.playerCard.duration = 7000;
    longer.outro.results.duration = 4000;
    const result = applyTimelineRules(timeline, layout, longer, CTX);
    if (!result.ok) throw new Error(result.reason);
    valid(result.timeline, layout);
    expect(sceneLength(result.timeline, 'player-card')).toBe(7000);
    expect(sceneLength(result.timeline, 'results')).toBe(4000);
    const gameplay = result.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    expect(gameplay.start).toBe(12_000);
    const sound = result.timeline.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    expect(sound.start).toBe(12_000);
  });

  it('moves every track when a card changes its length, the overlays that cover it growing', () => {
    const withTitle = defaultLayout();
    withTitle.elements.push(
      addedElement('custom-title', 'text', { scenes: ['playerCard', 'beatmapCard', 'gameplay'] }),
    );
    const timeline = build(withTitle);
    const longer = rules();
    longer.intro.playerCard.duration = 7000;
    const result = applyTimelineRules(timeline, withTitle, longer, CTX);
    if (!result.ok) throw new Error(result.reason);
    valid(result.timeline, withTitle);
    const at = (id: string) =>
      result.timeline.video.flatMap((t) => t.clips).find((c) => c.id === id) as {
        start: number;
        duration: number;
      };
    // The background under the card grows with it; what comes after it, on any track, moves.
    expect(at('background-player-card')).toMatchObject({ start: 0, duration: 7000 });
    expect(at('background-beatmap-card').start).toBe(7000);
    expect(at('background-gameplay').start).toBe(12_000);
    expect(at('playfield-1').start).toBe(12_000);
    expect(at('element-2-1').start).toBe(12_000);
    expect(at('results').start).toBe(72_000);
    const sound = result.timeline.audio
      .flatMap((t) => t.clips)
      .find((c) => c.id === 'gameplay-audio-1')!;
    expect(sound.start).toBe(12_000);
    // The title, which began with the player card, now covers 2 s more.
    const title = result.timeline.video
      .flatMap((t) => t.clips)
      .find((c) => c.kind === 'element' && c.elementId === 'custom-title')!;
    expect(title).toMatchObject({ start: 0, duration: 12_000 });
    // A locked track stays where it was.
    const locked = structuredClone(timeline);
    locked.video.find((t) => t.id === 'cards')!.locked = false;
    locked.video.find((t) => t.id === 'background')!.locked = true;
    const held = applyTimelineRules(locked, withTitle, longer, CTX);
    if (!held.ok) throw new Error(held.reason);
    expect(
      held.timeline.video.flatMap((t) => t.clips).find((c) => c.id === 'background-gameplay')!
        .start,
    ).toBe(10_000);
  });

  it('switches a card and its music off and on', () => {
    const timeline = build(layout, previewRules());
    const off = previewRules();
    off.intro.beatmapCard.enabled = false;
    const result = applyTimelineRules(timeline, layout, off, CTX);
    if (!result.ok) throw new Error(result.reason);
    valid(result.timeline, layout);
    const card = result.timeline.video
      .flatMap((t) => t.clips)
      .find((c) => c.id === 'beatmap-card')!;
    expect(card.disabled).toBe(true);
    const music = result.timeline.audio
      .flatMap((t) => t.clips)
      .find((c) => c.id === 'beatmap-card-music')!;
    expect(music.disabled).toBe(true);
    const again = applyTimelineRules(result.timeline, layout, previewRules(), CTX);
    if (!again.ok) throw new Error(again.reason);
    expect(JSON.stringify(again.timeline)).toBe(JSON.stringify(timeline));
  });

  it('sets the failure effect', () => {
    const failing = buildEditTimeline({
      rules: rules(),
      layout,
      tracks: null,
      facts: { ...FACTS, play: { ...FACTS.play, failTime: 30_000, end: 30_000 } },
    });
    const next = rules();
    next.failure.style = 'classic';
    next.failure.effectMs = 2500;
    const result = applyTimelineRules(failing, layout, next, CTX);
    if (!result.ok) throw new Error(result.reason);
    valid(result.timeline, layout);
    const fail = result.timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'fail')!;
    expect(fail).toMatchObject({ style: 'classic', duration: 2500 });
  });

  it('reads the music from the cards that are on, and the base rule when both are off', () => {
    const timeline = build(layout, previewRules());
    const off = previewRules();
    off.intro.playerCard.enabled = false;
    off.intro.beatmapCard.enabled = false;
    const result = applyTimelineRules(timeline, layout, off, CTX);
    if (!result.ok) throw new Error(result.reason);
    // Both songs went off with their cards: the rule is not read from them.
    expect(timelineRulesOf(result.timeline, previewRules()).intro.music).toBe('preview');
    const keep = previewRules();
    keep.intro.playerCard.enabled = false;
    keep.intro.music = 'none';
    const one = applyTimelineRules(timeline, layout, keep, CTX);
    if (!one.ok) throw new Error(one.reason);
    // The beatmap card is on and its song is off: that is the rule.
    expect(timelineRulesOf(one.timeline, rules()).intro.music).toBe('none');
  });

  it('gives back the time a shortened card gave up and keeps gaps that were there', () => {
    const timeline = build(layout);
    const gapped = structuredClone(timeline);
    const results = gapped.video.flatMap((t) => t.clips).find((c) => c.id === 'results')!;
    results.start += 2000;
    const short = rules();
    short.intro.playerCard.duration = 3000;
    const result = applyTimelineRules(gapped, layout, short, CTX);
    if (!result.ok) throw new Error(result.reason);
    const after = result.timeline.video.flatMap((t) => t.clips).find((c) => c.id === 'results')!;
    expect(after.start).toBe(results.start - 2000);
  });

  it('reads back the rules it applied', () => {
    const timeline = build(layout);
    const changed = rules();
    changed.intro.playerCard = { enabled: false, duration: 3000 };
    changed.outro.results.duration = 4000;
    changed.intro.music = 'none';
    const result = applyTimelineRules(timeline, layout, changed, CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(timelineRulesOf(result.timeline, rules())).toEqual(changed);
  });
});

describe('the mix rules on a time line', () => {
  /** Rules with a mix that is not the default anywhere. */
  function mixed(): TimelineRules {
    const value = rules();
    value.mix = {
      gameplay: { volumeDb: -3, stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1 } },
      cardMusic: { volumeDb: -9 },
      master: { volumeDb: 2, normalize: false, targetLufs: -16 },
    };
    return value;
  }

  it('reads back the mix of a time line it built', () => {
    const layout = defaultLayout();
    expect(timelineRulesOf(build(layout, mixed()), rules()).mix).toEqual(mixed().mix);
  });

  it('reads the faders of the tracks, the stems of the first game sound and the master', () => {
    const layout = defaultLayout();
    const timeline = build(layout);
    const game = timeline.audio.find((track) => track.id === 'gameplay-audio')!;
    game.volumeDb = -3;
    const sound = game.clips[0]!;
    if (sound.kind !== 'gameplayAudio') throw new Error('expected game sound');
    sound.stems = { musicDb: 0, hitsoundsDb: -2, effectsDb: 0 };
    timeline.master = { volumeDb: -1, normalize: false, targetLufs: -23 };
    const read = timelineRulesOf(timeline, rules()).mix;
    expect(read.gameplay).toEqual({
      volumeDb: -3,
      stems: { musicDb: 0, hitsoundsDb: -2, effectsDb: 0 },
    });
    expect(read.cardMusic).toEqual({ volumeDb: 0 });
    expect(read.master).toEqual({ volumeDb: -1, normalize: false, targetLufs: -23 });
  });

  it('reads a stem a clip may have above +12 dB into rules that are valid', () => {
    const timeline = build(defaultLayout());
    const sound = timeline.audio.find((track) => track.id === 'gameplay-audio')!.clips[0]!;
    if (sound.kind !== 'gameplayAudio') throw new Error('expected game sound');
    sound.stems = { musicDb: 18, hitsoundsDb: 24, effectsDb: -60 };
    const read = timelineRulesOf(timeline, rules());
    expect(read.mix.gameplay.stems).toEqual({ musicDb: 18, hitsoundsDb: 24, effectsDb: -60 });
    expect(firstProblem(() => checkTimelineRules(read, 'rules'))).toBe(null);
  });

  it('keeps the base mix for what the time line has no track or clip of', () => {
    const layout = defaultLayout();
    const timeline = build(layout);
    timeline.audio = timeline.audio.filter((track) => track.id !== 'gameplay-audio');
    timeline.links = timeline.links.filter((link) => !link.clips.includes('gameplay-audio-1'));
    const read = timelineRulesOf(timeline, mixed()).mix;
    expect(read.gameplay).toEqual(mixed().mix.gameplay);
  });

  it('applies the mix of the rules to an existing time line', () => {
    const layout = defaultLayout();
    const timeline = build(layout);
    const result = applyTimelineRules(timeline, layout, mixed(), CTX);
    if (!result.ok) throw new Error(result.reason);
    valid(result.timeline, layout);
    expect(timelineRulesOf(result.timeline, rules()).mix).toEqual(mixed().mix);
    expect(timeline.master.volumeDb).toBe(0);
  });
});

describe('layoutAfterClipsLeft', () => {
  /** `timeline` without the clips (and sounds) of element `id`. */
  function without(timeline: EditTimeline, id: string): EditTimeline {
    const copy = structuredClone(timeline);
    for (const track of copy.video) {
      track.clips = track.clips.filter(
        (clip) => !(clip.kind === 'element' && clip.elementId === id),
      );
    }
    for (const track of copy.audio) {
      track.clips = track.clips.filter(
        (clip) =>
          !(
            clip.kind === 'media' &&
            clip.source.kind === 'element' &&
            clip.source.elementId === id
          ),
      );
    }
    return copy;
  }

  it('deletes an element of the user’s own that lost its last clip', () => {
    const layout = withElement(defaultLayout(), addedElement('custom-1', 'text'));
    const before = build(layout);
    expect(elementClips(before, 'custom-1').length).toBeGreaterThan(0);
    const after = without(before, 'custom-1');
    const next = layoutAfterClipsLeft(layout, before, after);
    expect(next.elements.some((element) => element.id === 'custom-1')).toBe(false);
    expect(next.elements.length).toBe(layout.elements.length - 1);
  });

  it('hides a built-in element that lost its last clip, and keeps it in the layout', () => {
    const layout = defaultLayout();
    const before = build(layout);
    const shown = layout.elements.find(
      (element) => element.type !== 'playfield' && element.visible,
    )!;
    const after = without(before, shown.id);
    const next = layoutAfterClipsLeft(layout, before, after);
    const kept = next.elements.find((element) => element.id === shown.id)!;
    expect(kept.visible).toBe(false);
    expect(next.elements.length).toBe(layout.elements.length);
    // The others are as they were.
    expect(next.elements.filter((element) => element.id !== shown.id)).toEqual(
      layout.elements.filter((element) => element.id !== shown.id),
    );
  });

  it('keeps an element a clip still shows, or a sound of it still plays', () => {
    const layout = withElement(
      defaultLayout(),
      addedElement('custom-v', 'video', { options: { audio: 'mix' } }),
    );
    const before = reconcileElementClips(
      build(defaultLayout()),
      layout,
      defaultLayout(),
      ALWAYS_SEEN,
    );
    expect(layoutAfterClipsLeft(layout, before, before)).toBe(layout);
    // Its picture is gone, its sound is not: it stays.
    const pictureless = structuredClone(before);
    for (const track of pictureless.video) {
      track.clips = track.clips.filter(
        (clip) => !(clip.kind === 'element' && clip.elementId === 'custom-v'),
      );
    }
    expect(layoutAfterClipsLeft(layout, before, pictureless)).toBe(layout);
  });

  it('leaves the layout alone when no element lost a clip, or never had one', () => {
    const layout = defaultLayout();
    const timeline = build(layout);
    expect(layoutAfterClipsLeft(layout, timeline, timeline)).toBe(layout);
    // An element hidden from the start had no clip to lose.
    const hidden = layout.elements.find((element) => !element.visible)!;
    expect(layoutAfterClipsLeft(layout, timeline, without(timeline, hidden.id))).toBe(layout);
  });
});
