/**
 * The leaderboard, strain graph and keys of the built-in layout presets in their new boxes, what
 * an Arc leaderboard's `Mods gap` is where nothing was stored, and that the clips and presets
 * stored before the option and the new boxes existed load, resolve and draw as they always did.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, readLayoutPresetJson, upgradeStoredProject } from '../src/index.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { applyBuiltinLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { LAYOUT_BOXES, SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { clipOf, ok, scenario } from './edit-ops-fixtures.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { outline } from './set-pack-outline.ts';
import { setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

const SIDE_BLOCKS = ['strainGraph', 'leaderboard', 'keys'] as const;

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const preset = (id: string) => BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;

describe('the built-in layout presets of the sets', () => {
  for (const { tokens } of CHECKED_SETS) {
    const applied = applyBuiltinLayoutPreset(preset(`builtin:${tokens.id}`), BUILTIN_STYLES);
    const clips = savedElementClips(applied.tracks);
    const clipOfType = (type: string) => clips.find((clip) => clip.type === type)!;

    it(`${tokens.id}: put the side blocks in the layout boxes`, () => {
      for (const type of SIDE_BLOCKS) {
        const { x, y, width, height } = LAYOUT_BOXES[type];
        expect(clipOfType(type).transform.rect, type).toEqual({ x, y, width, height });
      }
      expect(LAYOUT_BOXES.leaderboard).toMatchObject({ x: 0, y: 374, width: 316, height: 424 });
      expect(LAYOUT_BOXES.strainGraph).toMatchObject({ x: 0, y: 200, width: 316, height: 162 });
      expect(LAYOUT_BOXES.keys).toMatchObject({ x: 1604, y: 396, width: 296, height: 104 });
    });

    it(`${tokens.id}: give a leaderboard Mods gap ${tokens.id === 'arc' ? '13' : 'nothing (the set has no such option)'}`, () => {
      const { options } = clipOfType('leaderboard');
      if (tokens.id === 'arc') expect(options.modsGap).toBe(13);
      else expect(options).not.toHaveProperty('modsGap');
    });

    it(`${tokens.id}: make the clips of a new project with those boxes and values`, () => {
      const project = projectOf(applied.tracks);
      const board = elementClipsOf(project).find((clip) => clip.type === 'leaderboard')!;
      expect(board.transform.rect).toEqual(LAYOUT_BOXES.leaderboard);
      expect(board.options.modsGap).toBe(tokens.id === 'arc' ? 13 : undefined);
      // The strain graph and the keys draw their texts as in the natural box, across more width.
      for (const type of ['strainGraph', 'keys'] as const) {
        const clip = elementClipsOf(project).find((entry) => entry.type === type)!;
        expect(clip.transform.rect, type).toEqual(LAYOUT_BOXES[type]);
      }
    });
  }

  it('leave the pack’s own sizes and places as they were', () => {
    expect(SET_BOXES.strainGraph).toEqual({ x: 0, y: 200, width: 304, height: 162 });
    expect(SET_BOXES.leaderboard).toEqual({ x: 0, y: 374, width: 304, height: 400 });
    expect(SET_BOXES.keys).toEqual({ x: 1620, y: 396, width: 280, height: 104 });
    for (const { tokens } of CHECKED_SETS) {
      const { pack } = setDrawing(tokens);
      for (const type of SIDE_BLOCKS) {
        const { x, y, width, height } = SET_BOXES[type];
        expect(pack(type).place, `${tokens.id} ${type}`).toEqual({ x, y });
        expect(pack(type).box, `${tokens.id} ${type}`).toMatchObject({ width, height });
      }
    }
  });

  it('gives the Arc leaderboard Mods gap 4 as its default and back at Reset options', () => {
    const style = BUILTIN_STYLES.get('builtin:leaderboard.arc')!;
    const spec = style.options.find((option) => option.key === 'modsGap')!;
    expect(spec).toMatchObject({ kind: 'number', label: 'Mods gap', default: 4, min: 0, max: 20 });
    expect(defaultOptions(style.options).modsGap).toBe(4);
    // Nor do the other styles of a leaderboard, but Rank chase, whose rows are the Arc board's.
    const chase = BUILTIN_STYLES.get('builtin:leaderboard.arc-chase')!;
    expect(chase.options.find((option) => option.key === 'modsGap')).toEqual(spec);
    for (const other of BUILTIN_STYLES.stylesOf('leaderboard')) {
      if (other.id !== style.id && other.id !== chase.id) {
        expect(
          other.options.some((option) => option.key === 'modsGap'),
          other.id,
        ).toBe(false);
      }
    }
    // A clip as the preset makes it (13) is back at 4 with `Reset options`; so is one given the
    // Arc style (a style change starts from the style's defaults).
    const stored = timeline({
      video: [
        videoTrack('board', [
          element('b1', 'leaderboard', 0, 1000, {
            styleId: style.id,
            options: { modsGap: 13 },
          }),
        ]),
      ],
    });
    const reset = ok(stored, { op: 'setLook', clips: ['b1'], resetOptions: true });
    expect((clipOf(reset.timeline, 'b1') as { options: Json }).options.modsGap).toBe(4);
    const classic = timeline({
      video: [videoTrack('board', [element('b1', 'leaderboard', 0, 1000)])],
    });
    const arc = ok(classic, { op: 'setLook', clips: ['b1'], styleId: style.id });
    expect((clipOf(arc.timeline, 'b1') as { options: Json }).options.modsGap).toBe(4);
  });

  it('adds a leaderboard, a strain graph and keys from Elements in the default style, at its own place', () => {
    // Elements adds the type's default style (the classic one, which has no Mods gap) with no box
    // of its own: it is drawn at its style's natural box, so the layout boxes are not involved.
    for (const type of SIDE_BLOCKS) {
      const added = ok(scenario(), { op: 'addElement', type, at: 0 });
      const clip = clipOf(added.timeline, added.select![0]!) as ElementClip;
      expect(clip.styleId, type).toBe(`builtin:${type}.classic`);
      expect(clip.transform.rect, type).toBeNull();
      expect(clip.options, type).not.toHaveProperty('modsGap');
    }
  });
});

describe('Mods gap of two Arc leaderboards', () => {
  it('changes the clip it is set on and leaves the other clip’s value and frames alone', () => {
    const arc = CHECKED_SETS.find(({ tokens }) => tokens.id === 'arc')!.tokens;
    const { pack } = setDrawing(arc);
    const board = (id: string) =>
      element(id, 'leaderboard', 0, 1000, {
        styleId: 'builtin:leaderboard.arc',
        options: { modsGap: 13 },
        transform: {
          ...element(id, 'leaderboard', 0, 1).transform,
          rect: { ...LAYOUT_BOXES.leaderboard },
        },
      });
    const both = timeline({
      video: [videoTrack('first', [board('a')]), videoTrack('second', [board('b')])],
    });
    const frames = (clip: ElementClip) =>
      outline(
        frameIn(
          pack('leaderboard'),
          state('normal', {
            box: { width: clip.transform.rect!.width, height: clip.transform.rect!.height },
            params: clip.options as never,
          }),
          arc.theme,
        ),
      );
    const before = frames(clipOf(both, 'b') as ElementClip);
    const edited = ok(both, { op: 'setLook', clips: ['a'], option: { key: 'modsGap', value: 6 } });
    const a = clipOf(edited.timeline, 'a') as ElementClip;
    const b = clipOf(edited.timeline, 'b') as ElementClip;
    expect(a.options.modsGap).toBe(6);
    expect(b.options.modsGap).toBe(13);
    expect(JSON.stringify(b)).toBe(JSON.stringify(clipOf(both, 'b')));
    expect(frames(b)).toBe(before);
    // And the edit changes what the clip it was made on draws.
    expect(frames(a)).not.toBe(before);
  });
});

describe('Showcase', () => {
  it('has its strain graph and leaderboard 315 wide, one above the other, and its keys 315 wide', () => {
    const clips = savedElementClips(
      applyBuiltinLayoutPreset(preset('builtin:showcase'), BUILTIN_STYLES).tracks,
    );
    const rect = (type: string) => clips.find((clip) => clip.type === type)!.transform.rect;
    expect(rect('leaderboard')).toEqual({ x: 0, y: 350, width: 315, height: 408 });
    expect(rect('strainGraph')).toEqual({ x: 0, y: 139.125, width: 315, height: 196.875 });
    expect(rect('keys')).toEqual({ x: 1605, y: 406, width: 315, height: 84 });
    // The strain graph is as wide as the leaderboard and 14 px above it; the keys are 0.875 of
    // their natural 360 by 96 and centred on y 448.
    const graph = rect('strainGraph')!;
    const board = rect('leaderboard')!;
    const keys = rect('keys')!;
    expect(graph.width).toBe(board.width);
    expect(board.y - (graph.y + graph.height)).toBe(14);
    expect(graph.height / 200).toBe(graph.width / 320);
    expect(keys.width / 360).toBe(0.875);
    expect(keys.height / 96).toBe(0.875);
    expect(keys.y + keys.height / 2).toBe(448);
    // 315 by 408 is 0.926 and 0.927 of the style's natural 340 by 440: a stretch of 0.1 %.
    expect(clips.find((clip) => clip.type === 'leaderboard')!.styleId).toBe(
      'builtin:leaderboard.avatar',
    );
    expect(315 / 340).toBeCloseTo(0.9265, 4);
    expect(408 / 440).toBeCloseTo(0.9273, 4);
    expect(Math.abs(408 / 440 / (315 / 340) - 1)).toBeLessThan(0.001);
  });
});

/** An Arc leaderboard clip as 0.2.3 stored it: every option of the style but Mods gap. */
function storedArcBoard(rect: { x: number; y: number; width: number; height: number }): Json {
  const options = defaultOptions(BUILTIN_STYLES.get('builtin:leaderboard.arc')!.options);
  delete options.modsGap;
  return { styleId: 'builtin:leaderboard.arc', options, rect };
}

const SAMPLE = (): Json =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./fixtures/v0.2.2/project-two-leaderboards.json', import.meta.url)),
      'utf-8',
    ),
  ) as Json;

describe('a project stored before Mods gap and the new boxes', () => {
  // A project with two Arc leaderboards: one stretched to 340 by 400, one shrunk to 280 by 400.
  const boxes = [
    { x: 0, y: 374, width: 340, height: 400 },
    { x: 0, y: 374, width: 280, height: 400 },
  ];
  function project(): Json {
    const json = SAMPLE();
    const clips = json.timeline.video[13].clips as Json[];
    clips.forEach((clip, index) => {
      const stored = storedArcBoard(boxes[index]!);
      clip.styleId = stored.styleId;
      clip.options = { ...stored.options };
      clip.transform.rect = stored.rect;
    });
    return json;
  }
  const upgrade = (json: Json, version: number): Json =>
    upgradeStoredProject(json, version, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    }) as Json;

  for (const version of [1, 2]) {
    it(`keeps the boxes and writes no Mods gap when it is upgraded from format ${version}`, () => {
      const json = project();
      const before = JSON.stringify(json);
      const upgraded = upgrade(json, version);
      expect(JSON.stringify(json)).toBe(before);
      const clips = upgraded.timeline.video[13].clips as Json[];
      clips.forEach((clip, index) => {
        expect(clip.options, `clip ${index}`).not.toHaveProperty('modsGap');
        expect(clip.transform.rect).toEqual(boxes[index]);
      });
    });
  }

  it('reads Mods gap as 4 and draws as the clips always did', () => {
    const upgraded = upgrade(project(), 1);
    const resolved = resolveClipLooks(upgraded.timeline, BUILTIN_STYLES);
    expect(resolved.warnings).toEqual([]);
    const { pack } = setDrawing(CHECKED_SETS.find(({ tokens }) => tokens.id === 'arc')!.tokens);
    const arc = CHECKED_SETS.find(({ tokens }) => tokens.id === 'arc')!.tokens;
    const boards = elementClipsOf(resolved.timeline).filter((clip) => clip.type === 'leaderboard');
    expect(boards).toHaveLength(2);
    boards.forEach((clip, index) => {
      expect(clip.options.modsGap, `clip ${index}`).toBe(4);
      const box = boxes[index]!;
      // The tree the clip draws, with Mods gap as read, is the one it draws with the key left out
      // (the option's default); the snapshots of the stored boxes pin that tree from before the
      // option existed.
      const given = clip.options as Record<string, never>;
      const { modsGap: _read, ...without } = given;
      const at = (params: Record<string, never>) =>
        outline(frameIn(pack('leaderboard'), state('normal', { box, params }), arc.theme));
      const drawn = at(given);
      const plain = at(without);
      expect(drawn).toBe(plain);
    });
  });
});

describe('a layout preset stored before Mods gap and the new boxes', () => {
  /** The Arc preset as 0.2.3 stored it: the natural boxes and no Mods gap. */
  function stored(): string {
    const arc = structuredClone(preset('builtin:arc').parts.tracks!) as LayoutPresetTracks;
    for (const clip of savedElementClips(arc)) {
      if (!(SIDE_BLOCKS as readonly string[]).includes(clip.type)) continue;
      const natural = SET_BOXES[clip.type as (typeof SIDE_BLOCKS)[number]];
      clip.transform.rect = { ...natural };
      if (clip.type === 'leaderboard') delete (clip.options as Json).modsGap;
    }
    return JSON.stringify({
      format: 'osu-replay-director/layout-preset',
      version: 2,
      manifest: {
        name: 'Stored',
        author: 'Tester',
        createdAt: '2026-01-01T00:00:00Z',
        appVersion: '0.2.3',
        description: null,
        baseLayoutPreset: 'builtin:arc',
      },
      parts: { tracks: arc },
      assets: [],
      stylePacks: [],
    });
  }

  it('is read with the boxes it stored and without a Mods gap, and is not rewritten', () => {
    const result = readLayoutPresetJson(stored());
    if (!('layoutPreset' in result)) throw new Error(result.error);
    const clips = savedElementClips(result.layoutPreset.parts.tracks!);
    for (const type of SIDE_BLOCKS) {
      const clip = clips.find((entry) => entry.type === type)!;
      expect(clip.transform.rect, type).toEqual(SET_BOXES[type]);
    }
    const board = clips.find((entry) => entry.type === 'leaderboard')!;
    expect(board.options).not.toHaveProperty('modsGap');
  });
});
