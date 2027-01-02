/**
 * What earlier builds made by putting a horizontal picture in the middle of a vertical video: the
 * projects and the layout presets open, their added tracks as any others.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks, checkLayoutPreset, layoutPresetOfShape } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { editTimelineProblem } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { currentParts, newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { element, videoTrack } from '../../core/test/edit-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { PASSED, clipsOf, horizontal, vertical } from './vertical-opening-fixtures.ts';
import { PLAYER_DIM, editContext } from './project-fixtures.ts';

const BAND = { x: 0, y: 656.25, width: 1080, height: 607.5 };

/** A vertical project with a background made smaller and a text over it, as an earlier build left them. */
async function madeSmaller(): Promise<StudioProject> {
  const project = structuredClone(await vertical(horizontal(PASSED), PASSED));
  for (const clip of clipsOf(project.timeline)) {
    if (clip.kind === 'background') clip.transform.rect = { ...BAND };
  }
  const title = element('vertical-title-text', 'text', 0, 3000, {
    anchor: 'center',
    styleId: 'builtin:text.plain',
  });
  title.transform.rect = { x: 72, y: 230, width: 936, height: 370 };
  project.timeline.video.push(videoTrack('vertical-title', [title]));
  return project;
}

describe('a vertical project of an earlier build', () => {
  it('opens as it was', async () => {
    const made = await madeSmaller();
    const stored = openProject(builtinSceneLooks(), JSON.parse(JSON.stringify(made)));
    const again = projectOf(stored, LONG_INTRO_RULES, PASSED, PLAYER_DIM);
    expect(again.origin).toBe('kept');
    expect(again.project.timeline).toEqual(made.timeline);
  });
});

describe('a layout preset of an earlier build with a horizontal picture', () => {
  async function presets(): Promise<{ old: LayoutPreset; plain: LayoutPreset }> {
    const project = await madeSmaller();
    const parts = currentParts({
      project,
      prefs: DEFAULT_PREFS,
      rules: { base: LONG_INTRO_RULES, failed: false },
      frameMs: 1000 / 60,
      skinName: null,
    });
    const plain = layoutPresetOfShape(
      newLayoutPreset('Earlier sample', parts, '1.0.0', null),
      'vertical',
    );
    const old = structuredClone(plain);
    Object.assign(old.parts.tracks!, { horizontalPicture: true });
    return { old, plain };
  }

  it('is read', async () => {
    const { old } = await presets();
    expect(checkLayoutPreset(JSON.parse(JSON.stringify(old)))).toBeNull();
  });

  it('is applied as the same preset without the field', async () => {
    const { old, plain } = await presets();
    const on = { skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
    const applied = async (preset: LayoutPreset): Promise<EditTimeline> => {
      const was = await vertical(horizontal(PASSED), PASSED, 'Riso Vertical');
      const { timeline } = withPreset(preset, was, on);
      expect(editTimelineProblem(timeline, { looks: 'stored', assets: [] })).toBeNull();
      return timeline;
    };
    expect(await applied(old)).toEqual(await applied(plain));
  });
});
