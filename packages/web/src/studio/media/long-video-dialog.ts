/**
 * The question asked before a long video is placed whole (see `long-video.ts`): the file's length
 * and what placing all of it makes of the project, then Trim to the end of the video, Place all of
 * it or Cancel, and a box that remembers the choice.
 */

import { el } from '../../dom.ts';
import { openDialog } from '../../ui/dialog.ts';
import { formatSeconds } from '../../ui/time-format.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import { longLength } from './long-video.ts';
import type { LongAnswer, LongQuestion, LongVideoHost } from './long-video.ts';

/** Asks `question`; Esc, the close button and a click outside answer Cancel. */
export function askLongVideo(question: LongQuestion): Promise<LongAnswer> {
  return new Promise((resolve) => {
    let answer: LongAnswer = { choice: 'cancel' };
    const dialog = openDialog({
      title: 'A long video',
      name: 'long-video',
      size: 'md',
      onClose: () => resolve(answer),
    });
    const whole = Math.max(question.end, question.at + question.length);
    dialog.body.append(
      el('p', {
        attrs: { 'data-long': 'text' },
        text: `‘${question.name}’ is ${longLength(question.length)} long. Placing all of it makes the video ${longLength(whole)} long (now ${formatSeconds(question.end)}).`,
      }),
      el('p', {
        class: 'faint',
        attrs: { 'data-long': 'trim-hint' },
        text:
          question.trimmed === null
            ? 'The playhead is at the end of the video, so there is no room to cut it to.'
            : `Cut to the end of the video, it lasts ${longLength(question.trimmed)} and ends with the video; the rest of the file stays in the library.`,
      }),
    );
    const box = el('input', { attrs: { type: 'checkbox', 'data-long': 'remember' } });
    dialog.body.append(
      el('label', { class: 'studio-check' }, [box, el('span', { text: 'Don’t ask again' })]),
      el('p', {
        class: 'faint',
        text: 'Settings › Media says what to do with a long video, and can ask again.',
      }),
    );
    const button = (label: string, name: string, primary: boolean): HTMLButtonElement =>
      el('button', {
        class: primary ? 'btn btn--primary' : 'btn',
        text: label,
        attrs: { type: 'button', 'data-action': name },
      });
    const cancel = button('Cancel', 'cancel', false);
    const all = button('Place all of it', 'all', false);
    const trim = button('Trim to the end of the video', 'trim', true);
    trim.disabled = question.trimmed === null;
    cancel.addEventListener('click', () => dialog.close());
    for (const [choice, node] of [
      ['all', all],
      ['trim', trim],
    ] as const) {
      node.addEventListener('click', () => {
        answer = { choice, remember: box.checked };
        dialog.close();
      });
    }
    dialog.footer.append(cancel, all, trim);
    (question.trimmed === null ? all : trim).focus();
  });
}

/** The question as the studio asks it: with the media settings as they are now, and where an answer to remember goes. */
export function longVideoHost(
  media: () => MediaPrefs,
  setMedia: (media: MediaPrefs) => void,
): LongVideoHost {
  return {
    prefs: () => media().longVideo,
    ask: askLongVideo,
    remember: (remembered) =>
      setMedia({ ...media(), longVideo: { ...media().longVideo, ask: false, remembered } }),
  };
}
