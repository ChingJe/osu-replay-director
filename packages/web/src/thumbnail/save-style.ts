/**
 * "Save as thumbnail style": the thumbnail's design (its layout, styling and the values typed for
 * its tokens; never whose play it shows) becomes the thumbnail part of a style profile, either
 * the profile the project was made with or a new profile of that part alone. The pictures it
 * shows are packed with the profile. The accent stays the profile's (its theme part).
 */

import { PROFILE_LIMITS, PROFILE_PARTS, THUMBNAIL_TEMPLATES, profileWithParts } from '@ord/core';
import type { StoredProfile, ThumbnailDesign } from '@ord/core';
import { profileAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import type { ProfileLibrary } from '../profiles-ui/profile-library.ts';
import { newProfile } from '../profiles-ui/profile-look.ts';
import { openDialog } from '../ui/dialog.ts';

/** Where the style is saved: into a profile of the library, or as a new one called `name`. */
type Target = { kind: 'profile'; stored: StoredProfile } | { kind: 'new'; name: string };

/** Asks where to save; resolves to it, or null when the dialog is closed. */
function askTarget(applied: StoredProfile | null, suggested: string): Promise<Target | null> {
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
          ...(value === 'profile' && applied === null ? { disabled: '' } : {}),
        },
      });
    const intoProfile = radio('profile', applied !== null);
    const asNew = radio('new', applied === null);
    const name = el('input', {
      attrs: {
        type: 'text',
        maxlength: String(PROFILE_LIMITS.name),
        value: suggested,
        'aria-label': 'Profile name',
        'data-field': 'style-name',
      },
    });
    const sync = (): void => {
      name.disabled = !asNew.checked;
    };
    intoProfile.addEventListener('change', sync);
    asNew.addEventListener('change', sync);
    sync();
    dialog.body.append(
      el('p', {
        text: 'Saves the layout and styling of every element and the values you typed, not the replay’s data: other replays get the same look with their own data.',
      }),
      el('label', { class: 'thumb-choice' }, [
        intoProfile,
        applied === null
          ? 'Into the style profile of this project (it was not made with one)'
          : `Into the style profile “${applied.profile.manifest.name}”`,
      ]),
      el('label', { class: 'thumb-choice' }, [asNew, 'As a new style profile named']),
      el('label', { class: 'input' }, [name]),
      el('ul', { class: 'thumb-notes' }, [
        el('li', { text: 'The accent colour stays the profile’s (shared with the video).' }),
        el('li', {
          text: 'Your own pictures are kept in the library and packed with the profile.',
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
      if (intoProfile.checked && applied !== null) {
        target = { kind: 'profile', stored: applied };
      } else {
        const chosen = name.value.trim();
        if (chosen === '') return;
        target = { kind: 'new', name: chosen };
      }
      dialog.close();
    });
    dialog.footer.append(cancel, save);
    (applied === null ? name : save).focus();
  });
}

/**
 * Saves `design` as a thumbnail style (see the module's notes), asking where; resolves to what
 * was told the user, or null when nothing was saved.
 */
export async function saveThumbnailStyle(
  design: Readonly<ThumbnailDesign>,
  profiles: ProfileLibrary,
  presetId: string | null,
): Promise<string | null> {
  const applied = profiles.find(presetId);
  const template = THUMBNAIL_TEMPLATES.find((entry) => entry.id === design.templateId);
  const target = await askTarget(applied, `${template?.name ?? 'My'} thumbnail`);
  if (target === null) return null;
  const files = profileAssets({ thumb: design }, await refreshAssets());
  if (files === null) {
    throw new Error('A picture of the thumbnail is not in the library any more; choose it again.');
  }
  if (target.kind === 'profile') {
    const { stored } = target;
    const listed = new Map(stored.profile.assets.map((asset) => [asset.sha256, asset]));
    for (const file of files) listed.set(file.sha256, file);
    const profile = profileWithParts(
      {
        ...stored.profile,
        parts: { ...stored.profile.parts, thumb: structuredClone(design) },
        assets: [...listed.values()],
      },
      PROFILE_PARTS,
    );
    await call('profiles.save', { id: stored.id, profile });
    await profiles.refresh();
    return `Saved the thumbnail style to ${stored.profile.manifest.name}`;
  }
  const { version } = await call('app.info', {});
  const profile = newProfile(target.name, { thumb: structuredClone(design) }, version, null, files);
  await call('profiles.save', { id: null, profile });
  await profiles.refresh();
  return `Saved the thumbnail style as the style profile ${target.name}`;
}
