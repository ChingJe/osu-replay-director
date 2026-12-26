// The 0.4.0 samples load as current, keep their time line and are written back as they are.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  LAYOUT_PRESET_PARTS,
  PROJECT_FORMAT,
  checkProjectMeta,
  readLayoutPresetJson,
  upgradeStoredProject,
} from '@ord/core';
import type { LayoutPreset, ProjectMeta } from '@ord/core';
import { withoutStoredFailStyle } from '../../../test-support/stored-failure.ts';
import { withoutAddedCountry } from '../../../test-support/stored-country.ts';
import { withoutAddedExit } from '../../../test-support/stored-exit.ts';
import { expectOpensAsStored, sampleJson, sampleText } from './format-sample-read.ts';
import { V040_FACTS, V040_HORIZONTAL_ID, V040_VERTICAL_ID } from './format-sample-v040.ts';

describe.each([
  ['horizontal', 'project-horizontal.json', V040_HORIZONTAL_ID, undefined],
  ['vertical', 'project-vertical.json', V040_VERTICAL_ID, 'vertical'],
])('the 0.4.0 sample %s project', (_name, name, id, shape) => {
  const file = sampleJson('v0.4.0', name);

  it('is a project file of format 2 with the facts of its play and its shape', () => {
    expect(file).toMatchObject({ format: PROJECT_FORMAT, version: 2, id });
    expect(file.shape).toBe(shape);
    expect(file.project.timeline.shape).toBe(shape);
    expect(checkProjectMeta(file.meta)).toEqual(file.meta as ProjectMeta);
  });

  it('is current: nothing is upgraded, the very project comes back', () => {
    const context = { styles: BUILTIN_STYLES, accent: CLASSIC_THEME.accent, auto: null };
    expect(upgradeStoredProject(file.project, file.version, context)).toBe(file.project);
  });

  it('opens with its time line kept, no notice, and is saved as it was read', () => {
    expectOpensAsStored(file.project, V040_FACTS);
  });
});

describe('the 0.4.0 sample vertical layout preset', () => {
  const text = sampleText('v0.4.0', 'layout-preset-vertical.json');
  const read = readLayoutPresetJson(text);

  it('is read as it is: format 2, not upgraded, every part, for a vertical video', () => {
    expect(read).not.toHaveProperty('error');
    expect(read).toMatchObject({ upgraded: false });
    const preset = (read as { layoutPreset: LayoutPreset }).layoutPreset;
    expect(preset.shape).toBe('vertical');
    expect(Object.keys(preset.parts)).toEqual([...LAYOUT_PRESET_PARTS]);
    expect(text).not.toContain('"skinId"');
    expect(text).not.toContain('imported:');
  });

  it('is written back as it was read: no key added or dropped', () => {
    const { layoutPreset } = read as { layoutPreset: LayoutPreset };
    const kept = withoutStoredFailStyle(JSON.parse(text) as unknown);
    expect(
      `${JSON.stringify(withoutAddedExit(withoutAddedCountry(layoutPreset)), null, 2)}\n`,
    ).toBe(`${JSON.stringify(kept, null, 2)}\n`);
  });
});
