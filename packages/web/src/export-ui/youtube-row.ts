/** The export dialog's "YouTube files": a thumbnail and a text saved beside the video. */

import type { QueuedYoutube } from '@ord/core';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { YOUTUBE_FILES_HELP } from '../messages.ts';
import { createSwitch } from '../ui/switch.ts';
import { exportRow } from './export-row.ts';

const BESIDE = 'Thumbnail and text, beside the video';

/** Makes the two files from the project as it was when the dialog was opened. */
export interface YoutubeFilesMaker {
  /** Reads what they show, unless it is read already (`again`: in any case); whether all of it could be. */
  read(again: boolean): Promise<boolean>;
  /** What could not be read or drawn is in the `warning`; null once disposed. */
  make(): Promise<QueuedYoutube | null>;
  dispose(): void;
}

export interface YoutubeRow {
  readonly rows: readonly HTMLElement[];
  readonly on: boolean;
}

/** `changed` is called after the switch was turned. */
export function youtubeRow(
  initial: boolean,
  maker: YoutubeFilesMaker,
  changed: () => void,
): YoutubeRow {
  let on = initial;
  let lacking = false;
  const retry = el('button', {
    class: 'export-loudness__link',
    text: 'Try again',
    attrs: { type: 'button', 'data-export-youtube-retry': '' },
  });
  const warning = el(
    'p',
    { class: 'export-note export-warning', attrs: { 'data-export-youtube-warning': '' } },
    [
      'The thumbnail’s data could not be read. The video is not affected; the thumbnail and the text will lack its values.',
      retry,
    ],
  );
  const show = (): void => {
    warning.hidden = !(on && lacking);
  };
  const read = async (again: boolean): Promise<void> => {
    lacking = !(await maker.read(again));
    show();
  };
  retry.addEventListener('click', () => {
    if (retry.disabled) return;
    retry.disabled = true;
    retry.textContent = 'Trying…';
    void read(true).finally(() => {
      retry.disabled = false;
      retry.textContent = 'Try again';
    });
  });
  const control = createSwitch({
    label: 'YouTube files',
    stateText: { on: BESIDE, off: BESIDE },
    checked: on,
    name: 'export-youtube-files',
    onChange: (checked) => {
      on = checked;
      show();
      if (on) void read(false);
      changed();
    },
  });
  control.lastElementChild?.classList.add('faint');
  show();
  if (on) void read(false);
  const help = helpButton(
    'export-youtube-files',
    'YouTube files',
    YOUTUBE_FILES_HELP,
    'export-video',
  );
  return {
    rows: [exportRow('YouTube files', [control], help), warning],
    get on() {
      return on;
    },
  };
}
