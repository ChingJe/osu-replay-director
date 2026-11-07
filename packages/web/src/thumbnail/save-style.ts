/**
 * "Save as thumbnail style": the thumbnail's design (its layout, styling and the values typed for
 * its tokens; never whose play it shows) becomes the thumbnail part of a layout preset, and the
 * YouTube title and description templates its YouTube part unless the user leaves them out;
 * either into the layout preset the project was made with or as a new layout preset of those parts alone.
 * The pictures it shows are packed with the layout preset. The accent stays the layout preset's (its theme
 * part).
 */

import {
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
  THUMBNAIL_TEMPLATES,
  layoutPresetWithParts,
} from '@ord/core';
import type {
  LayoutPresetParts,
  StoredLayoutPreset,
  ThumbnailDesign,
  YoutubeTemplates,
} from '@ord/core';
import { layoutPresetAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import type { LayoutPresetLibrary } from '../layout-presets-ui/layout-preset-library.ts';
import { newLayoutPreset } from '../layout-presets-ui/layout-preset-look.ts';
import { openDialog } from '../ui/dialog.ts';

/** Where the style is saved: into a layout preset of the library, or as a new one called `name`. */
type Target = (
  { kind: 'layoutPreset'; stored: StoredLayoutPreset } | { kind: 'new'; name: string }
) & {
  /** Whether the YouTube templates are saved too. */
  youtube: boolean;
};

/** Asks where to save, and whether with the YouTube text; resolves to it, or null when closed. */
function askTarget(applied: StoredLayoutPreset | null, suggested: string): Promise<Target | null> {
  return new Promise((resolve) => {
    let target: Target | null = null;
    const dialog = openDialog({
      title: 'Save as thumbnail style',
      name: 'thumbnail-style',
      size: 'sm',
      onClose: () => resolve(target),
    });
    const radio = (value: string, checked: boolean): HTMLInputElement =>
      el('input', {
        attrs: {
          type: 'radio',
          name: 'thumbnail-style-target',
          value,
          'data-field': `style-${value}`,
          ...(checked ? { checked: '' } : {}),
          ...(value === 'layoutPreset' && applied === null ? { disabled: '' } : {}),
        },
      });
    const intoLayoutPreset = radio('layoutPreset', applied !== null);
    const asNew = radio('new', applied === null);
    const name = el('input', {
      attrs: {
        type: 'text',
        maxlength: String(LAYOUT_PRESET_LIMITS.name),
        value: suggested,
        'aria-label': 'Layout preset name',
        'data-field': 'style-name',
      },
    });
    const youtube = el('input', {
      attrs: { type: 'checkbox', checked: '', 'data-field': 'style-youtube' },
    });
    const sync = (): void => {
      name.disabled = !asNew.checked;
    };
    intoLayoutPreset.addEventListener('change', sync);
    asNew.addEventListener('change', sync);
    sync();
    dialog.body.append(
      el('p', {
        text: 'Saves the layout and styling of every element and the values you typed, not the replay’s data: other replays get the same look with their own data.',
      }),
      el('label', { class: 'thumb-choice' }, [
        intoLayoutPreset,
        applied === null
          ? 'Into the layout preset of this project (it was not made with one)'
          : `Into the layout preset “${applied.layoutPreset.manifest.name}”`,
      ]),
      el('label', { class: 'thumb-choice' }, [asNew, 'As a new layout preset named']),
      el('label', { class: 'input' }, [name]),
      el('label', { class: 'thumb-choice' }, [
        youtube,
        'Include the YouTube title / description templates',
      ]),
      el('ul', { class: 'thumb-notes' }, [
        el('li', { text: 'The accent colour stays the layout preset’s (shared with the video).' }),
        el('li', {
          text: 'Your own pictures are kept in the library and packed with the layout preset.',
        }),
      ]),
    );
    const cancel = el('button', { class: 'btn', text: 'Cancel', attrs: { type: 'button' } });
    cancel.addEventListener('click', () => dialog.close());
    const save = el('button', {
      class: 'btn btn--primary',
      text: 'Save style',
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    save.addEventListener('click', () => {
      if (intoLayoutPreset.checked && applied !== null) {
        target = { kind: 'layoutPreset', stored: applied, youtube: youtube.checked };
      } else {
        const chosen = name.value.trim();
        if (chosen === '') return;
        target = { kind: 'new', name: chosen, youtube: youtube.checked };
      }
      dialog.close();
    });
    dialog.footer.append(cancel, save);
    (applied === null ? name : save).focus();
  });
}

/**
 * Saves `design` (with `youtube`, unless left out) as a thumbnail style (see the module's notes),
 * asking where; resolves to what was told the user, or null when nothing was saved.
 */
export async function saveThumbnailStyle(
  design: Readonly<ThumbnailDesign>,
  youtube: Readonly<YoutubeTemplates>,
  layoutPresets: LayoutPresetLibrary,
  layoutPresetId: string | null,
): Promise<string | null> {
  const applied = layoutPresets.find(layoutPresetId);
  const template = THUMBNAIL_TEMPLATES.find((entry) => entry.id === design.templateId);
  const target = await askTarget(applied, `${template?.name ?? 'My'} thumbnail`);
  if (target === null) return null;
  const files = layoutPresetAssets({ thumb: design }, await refreshAssets());
  if (files === null) {
    throw new Error('A picture of the thumbnail is not in the library any more; choose it again.');
  }
  const parts: LayoutPresetParts = { thumb: structuredClone(design) };
  if (target.youtube) parts.youtube = { ...youtube };
  if (target.kind === 'layoutPreset') {
    const { stored } = target;
    const listed = new Map(stored.layoutPreset.assets.map((asset) => [asset.sha256, asset]));
    for (const file of files) listed.set(file.sha256, file);
    const layoutPreset = layoutPresetWithParts(
      {
        ...stored.layoutPreset,
        parts: { ...stored.layoutPreset.parts, ...parts },
        assets: [...listed.values()],
      },
      LAYOUT_PRESET_PARTS,
    );
    await call('layoutPresets.save', { id: stored.id, layoutPreset });
    await layoutPresets.refresh();
    return `Saved the thumbnail style to ${stored.layoutPreset.manifest.name}`;
  }
  const { version } = await call('app.info', {});
  const layoutPreset = newLayoutPreset(target.name, parts, version, null, files);
  await call('layoutPresets.save', { id: null, layoutPreset });
  await layoutPresets.refresh();
  return `Saved the thumbnail style as the layout preset ${target.name}`;
}
