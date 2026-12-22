/**
 * What is saved of the In and Out marks while one of them is dragged: a file that arrives or a
 * loudness that is measured in the middle of the drag is written with the marks as they were
 * kept, and the drag's own mark only when it is let go of somewhere else.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ProjectPlay } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { flushProjects } from '../src/project/project-files.ts';
import type { InOut, StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { flagDrag } from '../src/studio/timeline/pointer.ts';
import type { PointerHost } from '../src/studio/timeline/pointer.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

/** The projects written, in order. */
const saves: StudioProject[] = [];
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: { project?: StudioProject }) => {
    if (channel === 'projects.save') saves.push(request.project!);
    return Promise.resolve(channel === 'projects.save' ? null : []);
  },
  onEvent: () => () => {},
}));

const PLAY: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };
const PX_PER_MS = 0.1;
/** Far from the clips' edges: nothing to snap to. */
const KEPT: InOut = { in: 17_300, out: null };

let host: ProjectHost;
let state: StudioState;
beforeEach(async () => {
  (globalThis as unknown as { window: unknown }).window = { ord: {}, addEventListener: () => {} };
  host = new ProjectHost(
    { play: PLAY },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) =>
      startNewProject(
        opened,
        { scenes: builtinSceneLooks(), autoPlay: true, prefs: DEFAULT_PREFS },
        { source: () => Promise.resolve(null) },
      ),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  await host.ready();
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
  ({ state } = host.attach(FACTS, context, LOAD_LOOK));
  state.setInOut(KEPT);
  await flushProjects();
  saves.length = 0;
});
afterEach(async () => {
  await flushProjects();
  host.dispose();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const at = (ms: number) =>
  ({ clientX: ms * PX_PER_MS, clientY: 0, shiftKey: false }) as PointerEvent;
const dragOfIn = () =>
  flagDrag(
    {
      state,
      frameMs: () => 1000 / 60,
      facts: () => FACTS,
      pxPerMs: () => PX_PER_MS,
      snapping: () => false,
      playhead: () => 0,
      markers: () => [],
      timeAt: (x) => x / PX_PER_MS,
      laneAt: () => null,
      guide: () => {},
    } as PointerHost,
    at(KEPT.in!),
    'in',
  );
/** The marks of the projects written since the last look. */
const written = async (): Promise<InOut[]> => {
  await flushProjects();
  return saves.splice(0).map((project) => project.inOut);
};

const MEANWHILE: Record<string, () => void> = {
  'a file that arrives': () => void state.commit({ layoutPresetId: 'edited' }, 'Add a file'),
  'a loudness that is measured': () => state.setLoudness({ key: 'mix', lufs: -10, peak: 0.5 }),
};
describe.each(Object.entries(MEANWHILE))('%s while the In flag is dragged', (_name, happens) => {
  it.each(['Esc', 'put back'])('is written with the mark that is kept (%s)', async (end) => {
    const drag = dragOfIn();
    drag.move(at(19_000));
    expect(state.project.inOut.in).toBeCloseTo(19_000, -2);
    happens();
    expect(await written()).toEqual([KEPT]);
    // The drag goes on.
    expect(state.project.inOut.in).toBeCloseTo(19_000, -2);
    drag.move(at(18_000));
    if (end === 'Esc') drag.cancel();
    else {
      drag.move(at(KEPT.in!));
      expect(drag.finish(at(KEPT.in!))).toBe(false);
    }
    expect(state.project.inOut).toEqual(KEPT);
    expect(await written()).toEqual([]);
  });

  it('leaves the mark where it is let go of, which is written then', async () => {
    const drag = dragOfIn();
    drag.move(at(19_000));
    happens();
    expect(await written()).toEqual([KEPT]);
    expect(drag.finish(at(19_000))).toBe(true);
    const [now, ...more] = await written();
    expect(now!.in).toBeCloseTo(19_000, -2);
    expect(now).toEqual(state.project.inOut);
    expect(more).toEqual([]);
  });
});
