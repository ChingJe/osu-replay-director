/** What the preview is made from: each play of the project from its own session, facts and look. */
import { describe, expect, it, vi } from 'vitest';
import { playfieldClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import type { PreviewPlayback } from '../src/studio/preview/preview-source.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { FACTS, SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

vi.mock('../src/playback/result-hud.ts', () => ({
  resultHud: ({ score }: { score: number }, _sources: unknown, end: number) => ({ score, end }),
}));

const { PreviewSource } = await import('../src/studio/preview/preview-source.ts');

const run = (score: number) => ({
  events: [],
  widgetFeed: null,
  widgetSources: { of: score } as object,
  result: { score },
});

function setUp() {
  const timeline = withSecondPlay(newTimeline());
  const [first] = playfieldClipsOf(timeline);
  first!.look = { ...first!.look, skinId: 'stable:One' };
  timeline.video.unshift({
    ...timeline.video[0]!,
    id: 'other',
    transitions: [],
    clips: [
      {
        ...structuredClone(first!),
        id: 'other-1',
        play: 2,
        look: { ...first!.look, skinId: 'stable:Two' },
      },
    ],
  });
  const state = newState({ timeline, songOffsetMs: 24, ...SKIN_LOOK } as unknown as StudioProject);
  const facts = { ...FACTS, play: { ...FACTS.play, end: 70_000 } };
  const source = new PreviewSource({
    state,
    facts: FACTS,
    prefs: () => ({ export: { video: { fps: 30 } } }) as never,
    solo: () => new Set(),
    playback: () => null,
    toast: () => {},
  });
  const [mine, theirs] = [run(100), run(900)];
  const playback = {
    parts: 'first parts',
    session: mine,
    songUrl: null,
    others: [{ play: 2, player: 'Bo', parts: 'second parts', session: theirs, facts }],
  } as unknown as PreviewPlayback;
  return { source, playback, mine, theirs, facts };
}

describe('what the preview is made from', () => {
  it('gives each play its own parts, facts, look and result', () => {
    const { source, playback, facts } = setUp();
    const { plays, project } = source.of(playback);
    expect(plays.first).toMatchObject({ play: 'first parts', facts: FACTS });
    expect(plays.first.look.skinId).toBe('stable:One');
    expect(plays.of(2)).toMatchObject({ play: 'second parts', facts });
    expect(plays.of(2).look.skinId).toBe('stable:Two');
    expect(project.results.all()).toEqual([
      { score: 100, end: FACTS.play.end },
      { score: 900, end: 70_000 },
    ]);
    expect(source.mix(playback).facts.all()).toEqual([FACTS, facts]);
    expect(source.mix(playback).songOffsetMs).toBe(24);
  });

  it('keeps the results as the object they were while no play says anything else', () => {
    const { source, playback, mine, theirs } = setUp();
    const results = () => source.project(playback).results;
    const first = results();
    // Sources are made again when a board answers.
    mine.widgetSources = {};
    theirs.widgetSources = {};
    expect(results()).toBe(first);
    theirs.result.score = 901;
    theirs.widgetSources = {};
    const next = results();
    expect(next).not.toBe(first);
    expect(next.of(1)).toBe(first.of(1));
    expect(next.of(2)).toMatchObject({ score: 901 });
  });

  it('makes a result again for another run that says the same', () => {
    const { source, playback } = setUp();
    const first = source.project(playback).results;
    const another = { ...playback, session: run(100) } as unknown as PreviewPlayback;
    const next = source.project(another).results;
    expect(next).not.toBe(first);
    expect(next.first).toEqual(first.first);
  });
});
