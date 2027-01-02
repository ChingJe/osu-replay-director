import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { ELEMENT_TYPE_INFO, ELEMENT_TYPES } from '../src/styles/element-types.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { layLayoutPresetTracks } from '../src/edit/preset-tracks-place.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { verticalTimeline } from '../src/edit/vertical-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { colourOf, frame, node } from './character-ink-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, problemOf } from './edit-ops-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

describe('the character element', () => {
  it('is an info element drawn by Ink, placed at the right below the keys, in no preset', () => {
    expect(ELEMENT_TYPES).toContain('character');
    expect(ELEMENT_TYPE_INFO.character.group).toBe('info');
    expect(ELEMENT_TYPE_INFO.character.sizing).toBe('uniform');
    expect(ELEMENT_TYPE_INFO.character.defaultStyle).toBe('builtin:character.ink');
    expect(BUILTIN_STYLES.get('builtin:character.ink')?.type).toBe('character');
    const { box, place } = CHARACTER_INK;
    expect(box).toMatchObject({ width: 380, height: 330 });
    expect(place).toMatchObject({ x: 1520, y: 520 });
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      expect(JSON.stringify(preset), preset.id).not.toContain('"character"');
    }
  });

  it('is made only of the public format: the same pack passes as a user pack', () => {
    const own = { ...CHARACTER_INK, id: 'mine:character.ink' };
    const result = validateStylePack(own, ['style.json']);
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([]);
    expect(JSON.stringify(CHARACTER_INK.root)).not.toContain('builtin:');
  });

  it('is refused by a pack of a format version before 6, naming the one it needs', () => {
    const plain = (formatVersion: number) => ({
      ...minimalPack(),
      formatVersion,
      id: 'test:character.plain',
      type: 'character',
      root: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#000000' }],
    });
    const problems = (pack: Record<string, unknown>) => {
      const result = validateStylePack(pack, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(problems(plain(6))).toEqual([]);
    for (const version of [1, 2, 3, 4, 5]) {
      expect(problems(plain(version))).toEqual([
        `type: needs formatVersion 6 or later (this pack says ${version})`,
      ]);
    }
  });

  it('has a colour row for each part and a row for the device, the cat and the desk under their own headings', () => {
    const rows = (CHARACTER_INK.params ?? []).map((param) => [
      param.group,
      param.label,
      param.kind,
    ]);
    expect(rows).toEqual([
      ['Cat', 'Body', 'colour'],
      ['Cat', 'Outline', 'colour'],
      ['Cat', 'Eyes', 'colour'],
      ['Cat', 'Paws', 'colour'],
      ['Desk', 'Desk', 'colour'],
      ['Desk', 'Device', 'enum'],
      ['Desk', 'Tablet', 'colour'],
      ['Desk', 'Mouse pad', 'colour'],
      ['Desk', 'Keys', 'colour'],
      ['Desk', 'Pressed key', 'colour'],
      ['Desk', 'Pen', 'colour'],
      ['Desk', 'Mouse', 'colour'],
    ]);
  });
});

describe('clips of the character', () => {
  const both = timeline({
    video: [
      videoTrack('first', [
        element('a', 'character', 0, 1000, { styleId: 'builtin:character.ink' }),
      ]),
      videoTrack('second', [
        element('b', 'character', 0, 1000, { styleId: 'builtin:character.ink' }),
      ]),
    ],
  });
  const colours = { body: '#203040', pen: '#30c0a0' };
  const painted = (from: EditTimeline, clips: string[]): EditTimeline =>
    Object.entries(colours).reduce(
      (line, [key, value]) => ok(line, { op: 'setLook', clips, option: { key, value } }).timeline,
      from,
    );
  const drawn = (line: EditTimeline, id: string) =>
    frame({ params: (clipOf(line, id) as ElementClip).options as Record<string, string> });
  const characterIn = (line: EditTimeline): ElementClip =>
    elementClipsOf(line).find((clip) => clip.type === 'character')!;
  const arc = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:arc')!;
  const withCharacter = (): EditTimeline => {
    const added = ok(projectOf(arc.parts.tracks!), { op: 'addElement', type: 'character', at: 0 });
    return painted(added.timeline, [characterIn(added.timeline).id]);
  };

  it('keep their own colours: editing one leaves the other, and its picture, as they were', () => {
    const edited = painted(both, ['a']);
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
    expect(drawn(edited, 'b')).toEqual(drawn(both, 'b'));
    expect(colourOf(node(drawn(edited, 'a'), 'trunk-shape'))).toEqual(colourOfHex(colours.body));
    expect(colourOf(node(drawn(edited, 'a'), 'pen-body'))).toEqual(colourOfHex(colours.pen));
  });

  it('are edited together when both are selected', () => {
    const edited = painted(both, ['a', 'b']);
    for (const id of ['a', 'b'])
      expect((clipOf(edited, id) as ElementClip).options, id).toMatchObject(colours);
  });

  it('are the same in a project written and read, and after a layout preset is saved and laid', () => {
    const edited = withCharacter();
    const { options } = characterIn(edited);
    expect(options).toMatchObject(colours);
    const read = JSON.parse(JSON.stringify(edited)) as EditTimeline;
    expect(problemOf(read)).toBeNull();
    expect(characterIn(read).options).toEqual(options);

    const saved = JSON.parse(JSON.stringify(layoutPresetTracksOf(edited, 20)));
    const inPreset = savedElementClips(saved).filter((clip) => clip.type === 'character');
    expect(inPreset.map((clip) => clip.options)).toEqual([options]);
    const base = projectOf(arc.parts.tracks!);
    const laid = layLayoutPresetTracks(base, saved, { skip: [], countdown: [] }).timeline;
    expect(characterIn(laid).options).toEqual(options);
  });

  it('keep their colours and their proportions in a vertical version', () => {
    const edited = withCharacter();
    const { box, place } = CHARACTER_INK;
    const made = verticalTimeline(edited, {
      styles: BUILTIN_STYLES,
      placeOf: () => ({ placement: 'box', defaultBox: box }),
      boxOf: () => ({ x: place!.x, y: place!.y, width: box.width, height: box.height }),
      verticalBoxOf: () => null,
      playfield: { x: 384, y: 126, width: 1152, height: 864 },
    });
    expect(problemOf(made)).toBeNull();
    const clip = characterIn(made);
    expect(clip.styleId).toBe('builtin:character.ink');
    expect(clip.options).toEqual(characterIn(edited).options);
    const { rect } = clip.transform;
    expect(rect!.width / rect!.height).toBeCloseTo(box.width / box.height, 2);
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(1080);
  });

  it('take a height with the width that is set', () => {
    const { box } = CHARACTER_INK;
    const context = {
      ...CTX,
      keepsAspect: () => ELEMENT_TYPE_INFO.character.sizing === 'uniform',
      resolvedRects: new Map([
        [
          lookKey(clipOf(both, 'a') as ElementClip),
          { x: 0, y: 0, width: box.width, height: box.height },
        ],
      ]),
    };
    const { rect } = (
      clipOf(
        ok(both, { op: 'setSize', clip: 'a', width: 760 }, context).timeline,
        'a',
      ) as ElementClip
    ).transform;
    expect(rect).toMatchObject({ width: 760, height: 660 });
  });
});
