import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';

const FACES = {
  edit: {
    label: 'Edit video',
    tip: 'Edit the video: its layout, elements and timeline',
    icon: 'scissors',
  },
  player: {
    label: 'Playback view',
    tip: 'Playback view: watch the replay',
    icon: 'monitor-play',
  },
  library: { label: 'Library', tip: 'Back to the library', icon: 'chevron-left' },
} as const satisfies Record<string, { label: string; tip: string; icon: IconName }>;

/** Where the button goes: into the studio, or from it to the player or the library. */
export type StudioButtonFace = keyof typeof FACES;

/** The button, in the player's bottom-right transport row, that opens and closes the studio. */
export function studioButton(toggle: () => void): HTMLButtonElement {
  const { label, tip, icon: name } = FACES.edit;
  const button = el(
    'button',
    {
      class: 'btn btn--ghost studio-toggle',
      attrs: {
        type: 'button',
        'aria-pressed': 'false',
        'data-player': 'studio',
        'data-tip': tip,
        'data-tip-shortcut': 'player.studio',
      },
    },
    [icon(name, 'sm'), el('span', { text: label })],
  );
  button.addEventListener('click', toggle);
  return button;
}

export function faceStudioButton(button: HTMLButtonElement, face: StudioButtonFace): void {
  const { label, tip, icon: name } = FACES[face];
  button.setAttribute('aria-pressed', String(face !== 'edit'));
  button.setAttribute('aria-label', label);
  button.dataset.tip = tip;
  const text = button.querySelector('span')!;
  if (text.textContent === label) return;
  text.textContent = label;
  button.querySelector('svg')!.replaceWith(icon(name, 'sm'));
}
