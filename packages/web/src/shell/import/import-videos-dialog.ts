/**
 * The question an import asks when the beatmap sets in it have videos: import them too? One
 * dialog covers every file of the import. The button the setting prefers is the default one;
 * "Don't ask again" makes the answer the setting from then on.
 */

import type { ImportVideoOffer } from '@ord/core';
import { el } from '../../dom.ts';
import { formatBytes } from '../../text-format.ts';
import { openDialog } from '../../ui/dialog.ts';

export interface ImportVideosAnswer {
  /** Whether to import the videos. */
  readonly videos: boolean;
  /** The box "Don't ask again" was ticked. */
  readonly dontAskAgain: boolean;
}

/** The dialog's title: "This beatmap has a video", "3 of these beatmaps have videos". */
export function importVideosTitle(count: number): string {
  return count === 1 ? 'This beatmap has a video' : `${count} of these beatmaps have videos`;
}

/** What the dialog says under its title, and why the answer matters. */
export function importVideosText(count: number, bytes: number): string {
  const size = formatBytes(bytes);
  return count === 1
    ? `Import the video too? It takes ${size}. Without it, the beatmap video track stays empty for this beatmap.`
    : `Import the videos too? They take ${size}. Without them, the beatmap video track stays empty for these beatmaps.`;
}

/**
 * Asks whether to import the videos of `offers`; `preferred` is the setting, which decides the
 * default button. Resolves to null when the dialog is dismissed (Esc, the close button, a click
 * outside): the import is cancelled.
 */
export function askImportVideos(
  offers: readonly ImportVideoOffer[],
  preferred: boolean,
): Promise<ImportVideosAnswer | null> {
  return new Promise((resolve) => {
    let answer: ImportVideosAnswer | null = null;
    const { body, footer, close } = openDialog({
      title: importVideosTitle(offers.length),
      name: 'import-videos',
      size: 'sm',
      onClose: () => resolve(answer),
    });
    const many = offers.length > 1;
    const box = el('input', { attrs: { type: 'checkbox', 'data-field': 'dont-ask' } });
    body.append(
      el('p', {
        text: importVideosText(
          offers.length,
          offers.reduce((sum, offer) => sum + offer.bytes, 0),
        ),
      }),
      el(
        'ul',
        { class: 'import-videos__list', attrs: { 'data-field': 'videos' } },
        offers.map((offer) =>
          el('li', {}, [
            el('span', { text: offer.name }),
            el('span', { class: 'mono faint', text: formatBytes(offer.bytes) }),
          ]),
        ),
      ),
      el('label', { class: 'check-row' }, [box, 'Don’t ask again']),
    );
    const choose = (videos: boolean) => () => {
      answer = { videos, dontAskAgain: box.checked };
      close();
    };
    const make = (videos: boolean, label: string): HTMLButtonElement => {
      const button = el('button', {
        class: `btn${videos === preferred ? ' btn--primary' : ''}`,
        text: label,
        attrs: { type: 'button', 'data-action': videos ? 'with-videos' : 'without-videos' },
      });
      button.addEventListener('click', choose(videos));
      return button;
    };
    const without = make(false, many ? 'Without videos' : 'Without video');
    const withVideos = make(true, many ? 'Import videos' : 'Import video');
    footer.append(without, withVideos);
    (preferred ? withVideos : without).focus();
  });
}
