// The folder of a look made from a layout preset: a built-in look is what `newFolder` makes of it,
// a style that is installed or a draft gets a folder of its own, a style that is not there is told.
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { checkFolderLayout } from '../src/style-folders/layout-check.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import type { LayoutFile } from '../src/style-folders/layout-file.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import type { FolderStyle } from '../src/style-folders/layout-convert.ts';
import { newFolder, newFolderFromPreset } from '../src/style-folders/new-folder.ts';

// The look whose combo is drawn by the built-in info box style.
const BUILTIN = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;

/** The preset of `BUILTIN` with the style of the combo element named `styleId`, its options as given. */
function withComboStyle(styleId: string, options: Record<string, unknown>): LayoutPreset {
  const preset = structuredClone(builtinAsLayoutPreset(BUILTIN));
  for (const track of preset.parts.tracks!.video) {
    if (!('clips' in track)) continue;
    for (const clip of track.clips) {
      if (clip.type === 'combo') {
        clip.styleId = styleId;
        // A clip in a project holds every option of its style, as it was when the style was set.
        clip.options = { max: true, ...options } as never;
      }
    }
  }
  return preset;
}

/** The built-in pack of the combo that `BUILTIN` uses, as a style some other pack could be. */
function comboPack(): FolderStyle {
  const own = BUILTIN_PACKS.find((pack) => pack.manifest.id === 'builtin:combo.box')!;
  return {
    manifest: { ...own.manifest, id: 'acme:combo.fancy', name: 'Fancy' },
    needs: own.needs,
    sha256: 'a'.repeat(64),
  };
}

describe('the folder of a look made from a layout preset', () => {
  it('is what the built-in look makes, for every built-in look', () => {
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      const made = newFolderFromPreset(builtinAsLayoutPreset(builtin), () => undefined);
      const direct = newFolder(builtin.id);
      if ('error' in direct) throw new Error(direct.error);
      expect([...made.files.entries()], builtin.id).toEqual([...direct.files.entries()]);
      expect(made.unheld, builtin.id).toEqual(direct.unheld);
      expect(made.copied.size).toBe(0);
    }
  });

  it('gives a style that is installed a folder of its own, under the mine namespace', () => {
    const pack = comboPack();
    const preset = withComboStyle('acme:combo.fancy', {});
    const made = newFolderFromPreset(preset, (id) =>
      id === 'acme:combo.fancy' ? pack : undefined,
    );
    expect(made.copied).toEqual(new Map([['styles/combo', 'acme:combo.fancy']]));
    const style = JSON.parse(made.files.get('styles/combo/style.json')!) as Record<string, unknown>;
    expect(style.id).toBe('mine:combo.fancy');
    expect(style.$schema).toBe('../../schema/style.schema.json');
    const layout = JSON.parse(made.files.get('layout.json')!) as LayoutFile;
    // The entry names no style: the folder's own is meant.
    expect(layout.elements.combo).not.toHaveProperty('style');
    expect(made.unheld).toEqual([]);
    expect(layout.name).toBe(`${BUILTIN.name} (copy)`);
  });

  it('writes what a held style changes from its own defaults, and reads back as the same layout preset', () => {
    const pack = comboPack();
    const read = readLayoutFile(
      JSON.parse(
        newFolderFromPreset(withComboStyle('acme:combo.fancy', {}), () => pack).files.get(
          'layout.json',
        )!,
      ),
    );
    expect(read.problems).toEqual([]);
    const preset = withComboStyle('acme:combo.fancy', {});
    const held = new Map([['acme:combo.fancy', pack]]);
    const { layout, unheld } = presetToLookFolder(preset, held);
    expect(unheld).toEqual([]);
    // Nothing differs from the defaults of the held style: no options are written.
    expect(layout.elements.combo?.options).toBeUndefined();
    const folder = new Map<string, FolderStyle>([
      ['styles/combo', { ...pack, manifest: { ...pack.manifest, id: 'acme:combo.fancy' } }],
    ]);
    const again = lookFolderToPreset(
      { layout, styles: folder },
      { appVersion: 'x', createdAt: 'y' },
    );
    const comboClip = again.parts
      .tracks!.video.flatMap((track) => ('clips' in track ? track.clips : []))
      .find((clip) => clip.type === 'combo')!;
    expect(comboClip.styleId).toBe('acme:combo.fancy');
    expect(checkFolderLayout(layout, folder, new Set())).toEqual([]);
  });

  it('keeps an option that differs from the held style’s default, and no other', () => {
    const pack = comboPack();
    const held = new Map([['acme:combo.fancy', pack]]);
    const changed = presetToLookFolder(withComboStyle('acme:combo.fancy', { max: false }), held);
    expect(changed.layout.elements.combo?.options).toEqual({ max: false });
    expect(changed.unheld).toEqual([]);
    const same = presetToLookFolder(withComboStyle('acme:combo.fancy', { max: true }), held);
    expect(same.layout.elements.combo?.options).toBeUndefined();
    // Without the style held, the preset names a style the folder has no file for, and says so.
    const lost = presetToLookFolder(withComboStyle('acme:combo.fancy', { max: false }));
    expect(lost.unheld.join('\n')).toContain('a style that is not built in');
    expect(lost.unheld.join('\n')).not.toContain('acme');
  });

  it('tells a style that is not there and uses the default of its place instead', () => {
    const preset = withComboStyle('acme:combo.gone', { size: 3 });
    const made = newFolderFromPreset(preset, () => undefined);
    expect(made.unheld[0]).toContain('a style that is not installed any more');
    expect(made.unheld[0]).not.toContain('acme');
    const layout = JSON.parse(made.files.get('layout.json')!) as LayoutFile;
    expect(readLayoutFile(layout).problems).toEqual([]);
    // The options of the style that is not there are not carried to the style that stands in.
    expect(layout.elements.combo?.options).toBeUndefined();
    expect(made.copied.size).toBe(0);
  });

  it('keeps the vertical shape of a layout preset', () => {
    const preset: LayoutPreset = { ...builtinAsLayoutPreset(BUILTIN), shape: 'vertical' };
    const { files, unheld } = newFolderFromPreset(preset, () => undefined);
    expect(unheld).toEqual([]);
    expect(JSON.parse(files.get('layout.json')!)).toMatchObject({ shape: 'vertical' });
  });

  it('says what a folder cannot hold of the layout preset, before anything is written', () => {
    const preset = structuredClone(builtinAsLayoutPreset(BUILTIN));
    preset.parts.cursor = { visible: true } as never;
    const made = newFolderFromPreset(preset, () => undefined);
    expect(made.unheld).toContain('the cursor');
  });
});
