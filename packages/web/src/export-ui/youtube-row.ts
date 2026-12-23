import type { QueuedYoutube } from '@ord/core';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { YOUTUBE_FILES_HELP } from '../messages.ts';
import { createSwitch } from '../ui/switch.ts';
import { exportRow } from './export-row.ts';

const BESIDE = 'Thumbnail and text, beside the video';

/** What could not be read: values, which both files show, or only pictures of the thumbnail. */
export type ThumbnailLack = 'values' | 'pictures';

const LACKS: Readonly<Record<ThumbnailLack, string>> = {
  values:
    'The thumbnail’s data could not be read. The video is not affected; the thumbnail and the text will lack its values.',
  pictures:
    'A picture of the thumbnail could not be read. The video and the text are not affected; the thumbnail will be drawn without it.',
};

/** Makes the two files from the project as it was when the dialog was opened. */
export interface YoutubeFilesMaker {
  /** Reads what they show, unless it is read already (`again`: in any case); null when all of it could be. */
  read(again: boolean): Promise<ThumbnailLack | null>;
  /** What could not be read or drawn is in the `warning`; null once disposed, or when the user does not export after all. */
  make(): Promise<QueuedYoutube | null>;
  dispose(): void;
}

export interface YoutubeRow {
  readonly rows: readonly HTMLElement[];
  readonly on: boolean;
}

export function youtubeRow(
  initial: boolean,
  maker: YoutubeFilesMaker,
  changed: () => void,
): YoutubeRow {
  let on = initial;
  let lacking: ThumbnailLack | null = null;
  const told = el('span');
  const retry = el('button', {
    class: 'export-loudness__link',
    text: 'Try again',
    attrs: { type: 'button', 'data-export-youtube-retry': '' },
  });
  const warning = el(
    'p',
    { class: 'export-note export-warning', attrs: { 'data-export-youtube-warning': '' } },
    [told, retry],
  );
  const show = (): void => {
    if (lacking !== null) told.textContent = LACKS[lacking];
    warning.hidden = !on || lacking === null;
  };
  const read = async (again: boolean): Promise<void> => {
    lacking = await maker.read(again);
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
