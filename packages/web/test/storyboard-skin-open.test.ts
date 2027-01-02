// A project saved before storyboard clips kept a skin, opened for a beatmap whose storyboard asks
// for the skin's pictures: each storyboard clip gets the first playfield clip's skin and switch as
// the project opens (and so its Skin rows), and a later edit of the playfield leaves it as it is.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  clipProperties,
  primaryPlayfieldLook,
  shapeOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import { PLAYER_DIM } from './project-fixtures.ts';
import { SAMPLE_FACTS } from './format-sample.ts';

type Clip = Record<string, unknown> & { id: string; kind: string };
type Stored = {
  timeline: { video: { id: string; clips: Clip[]; transitions?: unknown[] }[] };
} & Record<string, unknown>;

/** The format 2 sample project with a storyboard clip of no skin on a track of its own. */
function stored(): Stored {
  const file = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../core/test/fixtures/format-2/project.json', import.meta.url)),
      'utf-8',
    ),
  ) as { project: Stored };
  const project = file.project;
  const background = project.timeline.video[0]!.clips[0]!;
  const { blur: _blur, colour: _colour, ...rest } = background;
  const clip: Clip = {
    ...rest,
    id: 'sb',
    kind: 'storyboard',
    inPoint: 0,
    dim: 0.5,
    frame: 'beatmap',
  };
  project.timeline.video.splice(1, 0, {
    ...project.timeline.video[0]!,
    id: 'storyboard',
    clips: [clip],
    transitions: [],
  });
  return project;
}

const opened = (facts: PlayFacts): EditTimeline =>
  projectOf(openProject(builtinSceneLooks(), stored()), DEFAULT_TIMELINE_RULES, facts, PLAYER_DIM)
    .project.timeline;

const storyboardOf = (timeline: EditTimeline) =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === 'sb')!;

describe('opening a project whose storyboard clips have no skin', () => {
  it('gives them the first playfield clip’s skin on a storyboard that asks for it', () => {
    const timeline = opened({
      ...SAMPLE_FACTS,
      storyboard: { back: true, front: false, samples: [], skinSprites: true },
    });
    const { skinId, ignoreBeatmapSkin } = primaryPlayfieldLook(timeline);
    const clip = storyboardOf(timeline);
    expect(clip).toMatchObject({ skinId, ignoreBeatmapSkin });
    const skinRow = clipProperties(BUILTIN_STYLES).find((each) => each.id === 'skin')!;
    expect(skinRow.applies(clip, BUILTIN_STYLES, shapeOf(timeline))).toBe(true);
  });

  it('leaves them without one on any other storyboard', () => {
    const timeline = opened({
      ...SAMPLE_FACTS,
      storyboard: { back: true, front: false, samples: [] },
    });
    expect(storyboardOf(timeline)).not.toHaveProperty('skinId');
  });
});
