import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { sameData } from '../src/layout-presets/same-data.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { checkFolderLayout } from '../src/style-folders/layout-check.ts';

const MADE = { appVersion: 'test', createdAt: '2026-01-01T00:00:00.000Z' };

describe('a layout preset as a look folder and back', () => {
  for (const builtin of BUILTIN_LAYOUT_PRESETS) {
    it(`${builtin.name} comes back as it was, with nothing left out`, () => {
      const preset = builtinAsLayoutPreset(builtin);
      const { layout, unheld } = presetToLookFolder(preset);
      expect(unheld).toEqual([]);
      // The file is what a person edits: it goes through JSON and the strict reader.
      const read = readLayoutFile(JSON.parse(JSON.stringify(layout)));
      expect(read.problems).toEqual([]);
      expect(checkFolderLayout(layout, new Map(), new Set())).toEqual([]);
      const again = lookFolderToPreset({ layout: read.layout!, styles: new Map() }, MADE);
      expect(sameData(again.parts.tracks, preset.parts.tracks)).toBe(true);
      expect(sameData(again.parts.scenes, preset.parts.scenes)).toBe(true);
      expect(sameData(again.parts.thumb, preset.parts.thumb)).toBe(true);
      expect(again.stylePacks).toEqual([]);
    });
  }

  it('says what the folder cannot hold instead of dropping it', () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[2]!);
    const [first] = preset.parts.tracks!.video.filter((track) => 'clips' in track);
    if (first === undefined || !('clips' in first)) throw new Error('no element track');
    first.clips[0]!.timing = {
      start: { to: 'gameplayStart', offset: 5000 },
      end: { duration: 3000 },
    };
    preset.parts.export = {
      video: {} as never,
      fileNameTemplate: '{player}',
    };
    preset.parts.scenes!.results.push({ ...preset.parts.scenes!.results[0]! });
    const { unheld } = presetToLookFolder(preset);
    expect(unheld.join('\n')).toContain('"export" part');
    expect(unheld.join('\n')).toContain(`The track "${first.id}"`);
    expect(unheld.join('\n')).toContain('results has 2 looks');
  });

  it('lists a moved playfield, an audio track and a style that is not built in', () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    const playfield = preset.parts.tracks!.video.find(
      (track) => 'role' in track && track.role === 'playfield',
    );
    if (playfield === undefined || !('transform' in playfield)) throw new Error('no playfield');
    playfield.transform = { ...playfield.transform!, scale: 0.5 } as never;
    const audio = preset.parts.tracks!.audio[0]!;
    (audio as unknown as { volume: number }).volume = 0.3;
    const lines = presetToLookFolder(preset).unheld.join('\n');
    expect(lines).toContain(`The track "${playfield.id}"`);
    expect(lines).toContain(`The track "${audio.id}"`);

    const other = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    const [element] = other.parts.tracks!.video.filter((track) => 'clips' in track);
    if (element === undefined || !('clips' in element)) throw new Error('no element');
    element.clips[0]!.styleId = 'mine:combo.custom';
    expect(presetToLookFolder(other).unheld.join('\n')).toContain(
      'The style "mine:combo.custom" is not built in',
    );
  });
});
