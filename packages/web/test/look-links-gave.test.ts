// The places a followed look gave a track for are recorded from every step of the history that
// the new version was put in, not only from the step the project is at.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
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

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('the places given a track for', () => {
  it('include a place whose track was added in an earlier step of the history only', async () => {
    const folder = new LookFolder();
    // Version 1 has no pp element: the project has no pp track.
    const lean = structuredClone(SPEC);
    lean.layout.omit = ['pp'];
    const v1 = folder.save(lean);
    folder.applied = folder.appliedAs(1);
    const link = lookPort(folder);
    const state = studioState(studioProjectIn(v1));
    const links = new StyleLinks(() => 'p1', link.port);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1, { what: 'the link known' });
    await settle();
    expect(folder.applied!.given).not.toContain('styles/pp');
    // The person adds a track of their own named like the one the next version brings.
    const { timeline } = state.committed;
    state.commit(
      {
        timeline: {
          ...timeline,
          video: [...timeline.video, { ...timeline.video[0]!, id: 'pp', name: 'Mine', clips: [] }],
        },
      },
      'Add track',
    );
    // Version 2 has the pp element: the step before the person's gets its track, this one has it.
    const v2 = folder.save(SPEC);
    link.emit(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', v2.n), {
      what: 'version 2 drawn',
    });
    await settle();
    expect(folder.applied!.given).toContain('styles/pp');
    links.dispose();
  });
});
