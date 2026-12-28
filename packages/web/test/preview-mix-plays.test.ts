/** The preview mixes the sounds of every play, each in the skins its own clips chose. */
import { expect, it, vi } from 'vitest';
import { PerPlay } from '@ord/core/edit';
import { withSecondPlay } from './clip-independence-world.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { flush, reset, setUp } from './preview-mix-support.ts';

const heard = vi.hoisted(() => ({
  skins: [] as [string, string[]][],
  plans: [] as { facts: unknown; sounds: unknown }[],
}));
vi.mock('../src/export/audio/audio-plan.ts', () => ({
  playSounds: (play: string, events: string) => ({
    of: `${play} ${events}`,
    ensureSkins: async (
      ids: readonly string[],
      _load: unknown,
      onProblem: (id: string, error: unknown) => void,
    ) => {
      heard.skins.push([play, [...ids]]);
      for (const id of ids) if (id === 'imported:gone') onProblem(id, new Error('Gone'));
    },
  }),
  mixPlanOf: (input: { facts: unknown; sounds: unknown }) => {
    heard.plans.push(input);
    throw new Error('The plan is not what this test is about.');
  },
}));
vi.mock(
  '../src/export/audio/media-sources.ts',
  async () => (await import('./preview-mix-mocks.ts')).mediaSourcesModule,
);

it('has the sounds and the facts of each play, and tells once of a skin both miss', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const timeline = withSecondPlay(newTimeline());
  const track = timeline.audio.find(({ clips }) =>
    clips.some((clip) => clip.kind === 'gameplayAudio'),
  )!;
  const first = track.clips.find((clip) => clip.kind === 'gameplayAudio')!;
  const sound = (id: string, skinId: string) => ({ ...structuredClone(first), id, skinId });
  timeline.audio.push({
    ...track,
    id: 'more',
    clips: [
      sound('one', 'imported:one'),
      sound('one-gone', 'imported:gone'),
      { ...sound('two', 'imported:two'), play: 2 },
      { ...sound('two-gone', 'imported:gone'), play: 2 },
    ],
  });
  const facts = new PerPlay(FACTS, [[2, { ...FACTS, songLength: 1 }]]);
  const problems: string[] = [];
  const { mix, current, project } = setUp({
    plays: new PerPlay({ play: 'first', events: 'events' }, [
      [2, { play: 'second', events: 'run' }],
    ]) as never,
    onProblem: (message) => problems.push(message),
  });
  current.project = { ...project, timeline, facts };
  await expect(mix.begin(0, 'seek', null)).rejects.toThrow('not what this test');
  await flush();
  expect(heard.skins).toEqual([
    ['first', ['builtin:clean', 'imported:one', 'imported:gone']],
    ['second', ['imported:two', 'imported:gone']],
  ]);
  expect(problems).toHaveLength(1);
  expect(heard.plans[0]!.facts).toBe(facts);
  expect((heard.plans[0]!.sounds as PerPlay<{ of: string }>).all().map(({ of }) => of)).toEqual([
    'first events',
    'second run',
  ]);
  reset();
});
