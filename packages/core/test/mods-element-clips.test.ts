/**
 * The mods element as a clip: it is added from Elements in the type's default style at its own
 * place, none of the built-in layout presets has it, its options are the clip's own (editing one
 * clip leaves the other and its frames alone), and a project or a layout preset that has one
 * saves, reads and lays out the same.
 */
import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { layLayoutPresetTracks } from '../src/edit/preset-tracks-place.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
} from '../src/layout-presets/layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { ELEMENT_TYPE_INFO, ELEMENT_TYPES } from '../src/styles/element-types.ts';
import { clipOf, ok, scenario } from './edit-ops-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { outline } from './set-pack-outline.ts';
import { frameIn } from './set-pack-states.ts';
import { setDrawing } from './set-pack-draw.ts';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';

const arcPreset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:arc')!;

/** A project of the Arc layout preset with a mods element added from Elements. */
function withMods(): EditTimeline {
  return ok(projectOf(arcPreset.parts.tracks!), { op: 'addElement', type: 'mods', at: 0 }).timeline;
}

describe('the type of the mods element', () => {
  it('is an information element, stretched freely, drawn in Arc unless the user chooses', () => {
    expect(ELEMENT_TYPES).toContain('mods');
    expect(ELEMENT_TYPE_INFO.mods).toMatchObject({
      name: 'Mods',
      group: 'info',
      sizing: 'free',
      userAdded: false,
      defaultStyle: 'builtin:mods.arc',
    });
    expect(BUILTIN_STYLES.defaultOf('mods')?.id).toBe('builtin:mods.arc');
    expect(BUILTIN_STYLES.stylesOf('mods').map((style) => style.id)).toEqual([
      'builtin:mods.arc',
      'builtin:mods.block',
      'builtin:mods.hairline',
      'builtin:mods.arcade',
      'builtin:mods.riso',
      'builtin:mods.visor',
      'builtin:mods.facet',
    ]);
  });

  it('is added from Elements in Arc, with no box of its own, so it is drawn in its natural one', () => {
    const added = ok(scenario(), { op: 'addElement', type: 'mods', at: 0 });
    const clip = clipOf(added.timeline, added.select![0]!) as ElementClip;
    expect(clip.type).toBe('mods');
    expect(clip.styleId).toBe('builtin:mods.arc');
    expect(clip.transform.rect).toBeNull();
    expect(clip.options).toEqual({ speed: true, align: 'right', shadow: true });
    const pack = BUILTIN_STYLES.get('builtin:mods.arc')!;
    expect(pack.type).toBe('mods');
  });
});

describe('the built-in layout presets', () => {
  it('have no mods element, and a project made from each has none', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      expect(
        savedElementClips(preset.parts.tracks!).map((clip) => clip.type),
        preset.id,
      ).not.toContain('mods');
      expect(
        elementClipsOf(projectOf(preset.parts.tracks!)).map((clip) => clip.type),
        preset.id,
      ).not.toContain('mods');
    }
  });
});

describe('two mods elements', () => {
  const arc = ARC_TOKENS;
  const { pack } = setDrawing(arc);
  const both = timeline({
    video: [
      videoTrack('first', [element('a', 'mods', 0, 1000, { styleId: 'builtin:mods.arc' })]),
      videoTrack('second', [element('b', 'mods', 0, 1000, { styleId: 'builtin:mods.arc' })]),
    ],
  });
  const frames = (clip: ElementClip) =>
    outline(
      frameIn(
        pack('mods'),
        {
          name: 'two',
          values: {
            'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
            rate: 1.3,
            'rate.normal': 1.5,
          },
          params: clip.options as never,
        },
        arc.theme,
      ),
    );

  it('keep their own Speed and Align: editing one leaves the other, and its frames, as they were', () => {
    const before = frames(clipOf(both, 'b') as ElementClip);
    let edited = both;
    for (const [key, value] of [
      ['speed', false],
      ['align', 'left'],
    ] as const) {
      edited = ok(edited, { op: 'setLook', clips: ['a'], option: { key, value } }).timeline;
    }
    const a = clipOf(edited, 'a') as ElementClip;
    const b = clipOf(edited, 'b') as ElementClip;
    expect(a.options).toMatchObject({ speed: false, align: 'left' });
    expect(b).toEqual(clipOf(both, 'b'));
    expect(frames(b)).toBe(before);
    expect(frames(a)).not.toBe(before);
  });

  it('keep their own theme and their own Mod icons skin: editing one leaves the other as it was', () => {
    const before = frames(clipOf(both, 'b') as ElementClip);
    let edited = ok(both, {
      op: 'setThemeItem',
      clips: ['a'],
      item: 'accent',
      value: '#12ab34',
    }).timeline;
    edited = ok(edited, { op: 'setModIcons', clips: ['a'], skinId: 'imported:skin-one' }).timeline;
    const a = clipOf(edited, 'a') as ElementClip;
    const b = clipOf(edited, 'b') as ElementClip;
    expect(a.theme).not.toEqual((clipOf(both, 'a') as ElementClip).theme);
    expect(a.skinId).toBe('imported:skin-one');
    expect(b).toEqual(clipOf(both, 'b'));
    expect(b.skinId).toBeUndefined();
    expect(frames(b)).toBe(before);
  });

  it('refuse a value the options do not take', () => {
    expect(() =>
      ok(both, { op: 'setLook', clips: ['a'], option: { key: 'align', value: 'middle' } }),
    ).toThrow();
  });
});

describe('a project or a layout preset with a mods element', () => {
  it('is a project that passes the check, read back from its JSON as it was', () => {
    const edited = ok(withMods(), {
      op: 'setLook',
      clips: [elementClipsOf(withMods()).find((clip) => clip.type === 'mods')!.id],
      option: { key: 'align', value: 'center' },
    }).timeline;
    const read = JSON.parse(JSON.stringify(edited)) as unknown;
    expect(
      firstProblem(() => checkEditTimeline(read, 'timeline', { looks: 'stored', assets: [] })),
    ).toBeNull();
    expect(read).toEqual(edited);
    expect(elementClipsOf(read as EditTimeline).find((clip) => clip.type === 'mods')).toMatchObject(
      {
        styleId: 'builtin:mods.arc',
        options: { speed: true, align: 'center' },
      },
    );
  });

  it('is saved as a layout preset, which passes the check, is read back, and lays the same clip', () => {
    const timelineWith = withMods();
    const mods = elementClipsOf(timelineWith).find((clip) => clip.type === 'mods')!;
    const edited = ok(timelineWith, {
      op: 'setLook',
      clips: [mods.id],
      option: { key: 'speed', value: false },
    }).timeline;
    const saved = layoutPresetTracksOf(edited, 20);
    const layoutPreset: LayoutPreset = {
      format: LAYOUT_PRESET_FORMAT,
      version: LAYOUT_PRESET_FORMAT_VERSION,
      manifest: {
        name: 'With mods',
        author: 'Someone',
        createdAt: '2026-10-29T12:00:00.000Z',
        appVersion: '0.3.0',
        description: null,
        baseLayoutPreset: 'builtin:arc',
      },
      parts: { tracks: saved },
      assets: [],
      stylePacks: [],
    };
    expect(checkLayoutPreset(layoutPreset, BUILTIN_STYLES)).toBeNull();
    const json = JSON.stringify(layoutPreset);
    const read = readLayoutPresetJson(json, BUILTIN_STYLES);
    expect(read).toEqual({ layoutPreset, upgraded: false });
    const savedMods = savedElementClips(saved).filter((clip) => clip.type === 'mods');
    expect(savedMods).toHaveLength(1);
    expect(savedMods[0]).toMatchObject({
      styleId: 'builtin:mods.arc',
      options: { speed: false, align: 'right', shadow: true },
    });
    // Laid again over a project that has none, the clip comes back as it was.
    const base = projectOf(arcPreset.parts.tracks!);
    const laid = layLayoutPresetTracks(base, saved, { skip: [], countdown: [] }).timeline;
    const back = elementClipsOf(laid).filter((clip) => clip.type === 'mods');
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({
      styleId: 'builtin:mods.arc',
      options: { speed: false, align: 'right', shadow: true },
      transform: { rect: null },
    });
  });
});
