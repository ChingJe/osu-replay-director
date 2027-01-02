/**
 * The time lines `projectOf` makes of one play, and of two plays without a layout preset of the
 * user's, digest by digest as recorded: a change to any of them shows here. Record them again
 * (`vitest -u`) only in a commit that changes how such a time line is made.
 */
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { LookId } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { LayoutPresetTracks, PlayFacts } from '@ord/core/edit';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { layoutPresetLook, openProject } from '../src/project/project.ts';
import type { OpenedProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import { FACTS, PLAYER_DIM } from './project-fixtures.ts';

const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: 5000, failTime: 5000 } };
const EARLIER: PlayFacts = { ...FACTS, play: { ...FACTS.play, start: -3000, end: 7000 } };

const digest = (opened: OpenedProject, facts: PlayFacts, others: [PlayFacts] | [] = []) => {
  const { project, notes } = projectOf(
    opened,
    DEFAULT_TIMELINE_RULES,
    facts,
    PLAYER_DIM,
    others.map((second) => ({ play: 2 as const, facts: second })),
  );
  const text = JSON.stringify({ timeline: project.timeline, notes });
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
};

const alone = (tracks?: LayoutPresetTracks): OpenedProject => ({
  ...openProject(builtinSceneLooks()),
  tracks: tracks ?? null,
});

const beside = (look: LookId, left: 1 | 2 = 1): OpenedProject => {
  const opened = openProject(builtinSceneLooks());
  const { scenes } = layoutPresetLook(`builtin:${look}-of-two`)!;
  return {
    ...opened,
    look: { ...opened.look, scenes },
    beside: {
      replay: { kind: 'replay', hash: 'b'.repeat(32) },
      players: ['Ostrelle', 'Marlowick'],
      look,
      left,
    },
  };
};

const presetTracks = (change?: (tracks: LayoutPresetTracks) => void): LayoutPresetTracks => {
  const tracks = sampleLayoutPreset().parts.tracks!;
  change?.(tracks);
  return tracks;
};
const firstClip = (tracks: LayoutPresetTracks) =>
  tracks.video.flatMap((entry) => ('clips' in entry ? entry.clips : []))[0]!;

it('makes the time lines of one play, and of two without a layout preset, as before', () => {
  const digests = {
    'one play': digest(alone(), FACTS),
    'one play that fails': digest(alone(), FAILED),
    'one play, a layout preset': digest(alone(presetTracks()), FACTS),
    'one play, a clip with no place': digest(
      alone(
        presetTracks((tracks) => {
          firstClip(tracks).timing = {
            start: { to: 'sceneStart', scene: 'results', offset: 100 },
            end: { to: 'sceneStart', scene: 'playerCard', offset: 0 },
          };
        }),
      ),
      FACTS,
    ),
    'one play, tracks that do not fit': digest(
      alone(presetTracks((tracks) => Object.assign(firstClip(tracks), { opacity: 99 }))),
      FACTS,
    ),
    'two plays, arc': digest(beside('arc'), FACTS, [FACTS]),
    'two plays, riso, the second on the left': digest(beside('riso', 2), FACTS, [FACTS]),
    'two plays, facet, the second fails': digest(beside('facet'), FACTS, [FAILED]),
    'two plays, block, the second starts earlier': digest(beside('block'), FAILED, [EARLIER]),
  };
  expect(digests).toMatchInlineSnapshot(`
    {
      "one play": "3bb16a977db7c4c3",
      "one play that fails": "6ba65c73521fc726",
      "one play, a clip with no place": "afe94d6f49f425d0",
      "one play, a layout preset": "17b3ebb95fdea207",
      "one play, tracks that do not fit": "a4858f60621c8c91",
      "two plays, arc": "d9a084264587ee04",
      "two plays, block, the second starts earlier": "e1c874ac8ff2f403",
      "two plays, facet, the second fails": "6a4f7e9799ee9dc5",
      "two plays, riso, the second on the left": "ec73ab4474e22fab",
    }
  `);
});
