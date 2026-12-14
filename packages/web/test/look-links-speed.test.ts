// A save of a look folder, with a project of some hundreds of clips and a long history, must not
// stall the studio: only the places whose values the version changes are worked out, in each step.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import type { EditTimeline, ElementClip, VideoClip } from '@ord/core/edit';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
  editClip,
  lookPort,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

const SPEC: VersionSpec = {
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {} },
};

const CLIPS = 300;
const STEPS = 100;
/** Generous: the point is that a save costs a fraction of a second, not that it is fast on this computer. */
const LIMIT_MS = 4000;

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('a save of a look folder in a big project', () => {
  it(`merges ${CLIPS} clips in each of ${STEPS} steps of the history without stalling`, async () => {
    const folder = new LookFolder();
    const v1 = folder.save(SPEC);
    const text = folder.state;
    folder.applied = { number: 1, sha256: text.versions[0]!.layout!, layout: text.shownLayout! };
    const project = studioProjectIn(v1);
    // Many clips on the combo track (cuts of the play), and many more on tracks of their own.
    const base = comboOf(project);
    const crowd: VideoClip[] = Array.from({ length: CLIPS }, (_, index) => ({
      ...structuredClone(base),
      id: `crowd-${index}`,
      start: base.start + index * 10,
      duration: 5,
    }));
    const video = project.timeline.video.map((track) =>
      track.clips.some((clip) => clip.id === base.id)
        ? { ...track, clips: [...track.clips, ...crowd.slice(0, CLIPS / 2)] }
        : track,
    );
    video.push({
      id: 'crowd',
      name: 'Crowd',
      group: null,
      locked: false,
      kind: 'video',
      disabled: false,
      clips: crowd.slice(CLIPS / 2),
      transitions: [],
    } as never);
    const state = studioState({
      ...project,
      timeline: { ...project.timeline, video } as EditTimeline,
    });
    const { port, emit } = lookPort(folder);
    const links = new StyleLinks(() => 'p1', port);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1, { what: 'the link known' });
    await settle();
    for (let step = 0; step < STEPS; step++) {
      editClip(
        state,
        `crowd-${step}`,
        (clip) =>
          ({
            ...clip,
            options: { ...clip.options, size: 41 + (step % 9) },
          }) as ElementClip,
      );
    }
    expect(state.projects.length).toBeGreaterThan(STEPS);

    const started = performance.now();
    const made = folder.save({
      ...SPEC,
      layout: { ...SPEC.layout, accent: '#445566', sizes: { 'styles/combo': 30 } },
    });
    emit(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', made.n), {
      what: 'the version drawn',
    });
    const took = performance.now() - started;
    // The person's sizes stay in every step; the rest follows the version.
    const clip = state.committed.timeline.video
      .flatMap((track) => track.clips)
      .find((entry) => entry.id === 'crowd-0') as ElementClip;
    expect(clip.options.size).toBe(41);
    expect(clip.theme.accent).toBe('#445566');
    expect(took).toBeLessThan(LIMIT_MS);
    process.stdout.write(
      `look save: ${took.toFixed(0)} ms for ${CLIPS} clips in ${state.projects.length} steps\n`,
    );
    links.dispose();
  });
});
