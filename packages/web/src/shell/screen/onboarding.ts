/**
 * The welcome shown instead of the empty list when no osu! installation was
 * found and nothing was imported: four ways to start. Pasting a score link
 * needs the osu! API; until it is set up, its card says so (and the dialog it
 * opens shows how to set it up).
 */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';

export interface OnboardingOptions {
  onPickFiles(): void;
  onScoreLink(): void;
  /** Whether the osu! API is set up. */
  apiUsable: boolean;
  onLocateOsu(): void;
  onUseLibrary(): void;
}

function card(options: {
  name: string;
  iconName: IconName;
  title: string;
  text: string;
  onClick: () => void;
  note?: string;
}): HTMLElement {
  const button = el(
    'button',
    {
      class: 'onboarding__card',
      attrs: { type: 'button', 'data-card': options.name },
    },
    [
      el('span', { class: 'onboarding__icon' }, [icon(options.iconName)]),
      el('b', { text: options.title }),
      el('small', { text: options.text }),
      options.note ? el('span', { class: 'badge', text: options.note }) : null,
    ],
  );
  button.addEventListener('click', options.onClick);
  return button;
}

export function onboarding(options: OnboardingOptions): HTMLElement {
  return el('div', { class: 'onboarding', attrs: { id: 'onboarding' } }, [
    el('div', { class: 'onboarding__logo' }),
    el('h2', { text: 'Welcome to osu-replay-director' }),
    el('p', { text: 'osu! was not found on this computer. No problem, start with any of these:' }),
    el('div', { class: 'onboarding__cards' }, [
      card({
        name: 'files',
        iconName: 'download',
        title: 'Drop or choose files',
        text: '.osz beatmaps, .osk skins, .osr replays: just drag them into the window',
        onClick: options.onPickFiles,
      }),
      card({
        name: 'score-link',
        iconName: 'link',
        title: 'Paste a score link',
        text: 'Download a replay from the osu! website and play it',
        onClick: options.onScoreLink,
        ...(options.apiUsable ? {} : { note: 'Needs osu! API' }),
      }),
      card({
        name: 'locate',
        iconName: 'folder',
        title: 'Locate osu! folder',
        text: 'If osu! is in a non-default place or on an external drive',
        onClick: options.onLocateOsu,
      }),
      card({
        name: 'use-library',
        iconName: 'folder-open',
        title: 'Use an existing library',
        text: 'On a new computer: take the projects, layout presets and settings from a library folder you made before',
        onClick: options.onUseLibrary,
      }),
    ]),
    el('div', { class: 'onboarding__note' }, [
      icon('check'),
      'Works without osu! installed: imported files are kept in the app’s own library.',
    ]),
  ]);
}
