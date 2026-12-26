/**
 * The "Paste score link…" dialog: it shows what a pasted link to a score on the osu! website
 * names (`osuApi.scoreLink`: the player, grade, mods, accuracy, combo, pp, the beatmap and
 * whether the library has it), and "Download replay" imports its replay into the library
 * (`osuApi.downloadReplay`). While the dialog is open the replay is then selected in the library
 * and Play plays it; a download that ends after it was closed is told in a notice instead.
 * Without the API the field is turned off and the dialog says how to set the API up.
 */

import { parseScoreLink } from '@ord/core';
import type { ImportResult, ScoreLinkPreview } from '@ord/core';
import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import type { IndexedReplay } from '../../library/library-index.ts';
import { openDialog } from '../../ui/dialog.ts';
import { helpButton } from '../../help/help-button.ts';
import { icon } from '../../ui/icons.ts';
import { apiSetupNote } from './api-access.ts';
import type { ApiAccess } from './api-access.ts';
import {
  SCORE_LINK_PLACEHOLDER,
  downloadLabel,
  lookUpButton,
  scoreLinkCard,
  scoreLinkField,
} from '../../ui/score-link-parts.ts';
import { websiteLink } from '../detail/leaderboard-tab.ts';
import { describeError, downloadedReplayNotice } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';

export interface ScoreLinkDialogOptions {
  readonly api: ApiAccess;
  /**
   * The replay `id` was imported: selects it in the library once listed, and resolves to it
   * (null when it is not listed within a few seconds or `closed` aborts first; the result is
   * shown anyway).
   */
  reveal(id: string, closed: AbortSignal): Promise<IndexedReplay | null>;
  /** Plays a replay whose beatmap the library has. */
  play(replay: IndexedReplay): void;
}

/** What the dialog shows under the field. */
type Stage =
  | { kind: 'idle' }
  | { kind: 'invalid' }
  | { kind: 'loading' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'preview'; preview: ScoreLinkPreview }
  | { kind: 'downloading'; preview: ScoreLinkPreview }
  | { kind: 'done'; preview: ScoreLinkPreview; change: string; replay: IndexedReplay | null };

export function openScoreLinkDialog(options: ScoreLinkDialogOptions): void {
  const closed = new AbortController();
  const { body, footer, close } = openDialog({
    title: 'Paste score link',
    name: 'score-link',
    size: 'md',
    onClose: () => closed.abort(),
  });
  const usable = options.api.usable;
  const input = el('input', {
    attrs: {
      id: 'score-link-input',
      type: 'url',
      placeholder: SCORE_LINK_PLACEHOLDER,
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Score link',
    },
  });
  const lookUp = lookUpButton();
  const result = el('div', { class: 'score-link__result', attrs: { id: 'score-link-result' } });
  const primary = el('button', {
    class: 'btn btn--primary',
    attrs: { type: 'button', 'data-action': 'score-download' },
  });
  const cancel = el('button', { class: 'btn', text: 'Close', attrs: { type: 'button' } });
  cancel.addEventListener('click', close);
  footer.append(cancel, primary);
  body.append(
    el('p', {
      class: 'faint',
      text: 'Paste the link of a score on the osu! website: https://osu.ppy.sh/scores/ and a number. Its replay is downloaded into the library.',
    }),
    scoreLinkField(input, lookUp, helpButton('score-link')),
    usable ? result : apiSetupNote(options.api.state, 'Downloading a replay from a score link'),
  );

  let stage: Stage = { kind: 'idle' };
  /** Numbers what the field was read for, a text that is no link too; only the latest is shown. */
  let asked = 0;
  const set = (next: Stage): void => {
    stage = next;
    render();
  };

  /** The link last asked about; asked again only after a failure. */
  let askedText: string | null = null;
  const ask = (): void => {
    // Another look-up would be replaced by how the download under way ends.
    if (stage.kind === 'downloading') return;
    const text = input.value.trim();
    if (text === askedText && stage.kind !== 'failed') return;
    askedText = null;
    const number = ++asked;
    if (text === '' || parseScoreLink(text) === null) {
      set({ kind: text === '' ? 'idle' : 'invalid' });
      return;
    }
    askedText = text;
    set({ kind: 'loading' });
    call('osuApi.scoreLink', { link: text }).then(
      (preview) => {
        if (number === asked) set({ kind: 'preview', preview });
      },
      (error: unknown) => {
        if (number === asked) set({ kind: 'failed', error });
      },
    );
  };

  const download = async (preview: ScoreLinkPreview): Promise<void> => {
    set({ kind: 'downloading', preview });
    try {
      const imported: ImportResult = await call('osuApi.downloadReplay', { score: preview.link });
      if (!imported.ok) throw new IpcCallError(imported.error.code, imported.error.message);
      const replay = await options.reveal(imported.id, closed.signal);
      if (closed.signal.aborted) {
        const notice = downloadedReplayNotice(preview.score.user.username, imported.change);
        showToast(notice.text, notice.kind);
        return;
      }
      set({ kind: 'done', preview, change: imported.change, replay });
    } catch (error) {
      if (closed.signal.aborted) showToast(describeError(error), 'error');
      else set({ kind: 'failed', error });
    }
  };

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') ask();
  });
  // A paste looks the link up at once (the value is updated after the event).
  input.addEventListener('paste', () => window.setTimeout(ask));
  lookUp.addEventListener('click', ask);
  primary.addEventListener('click', () => {
    if (stage.kind === 'preview') void download(stage.preview);
    else if (stage.kind === 'done' && stage.replay?.difficulty) {
      const { replay } = stage;
      close();
      options.play(replay);
    }
  });

  function render(): void {
    const playable = stage.kind === 'done' && (stage.replay?.difficulty ?? null) !== null;
    primary.replaceChildren(
      ...(playable
        ? [icon('play', 'solid'), 'Play']
        : stage.kind === 'downloading'
          ? [el('span', { class: 'spinner' }), 'Downloading…']
          : downloadLabel()),
    );
    primary.disabled = !(playable || (stage.kind === 'preview' && stage.preview.score.hasReplay));
    input.disabled = lookUp.disabled = !usable || stage.kind === 'downloading';
    result.dataset.state = stage.kind;
    result.replaceChildren(...stageBody(stage));
  }

  render();
  if (usable) input.focus();
}

function stageBody(stage: Stage): HTMLElement[] {
  switch (stage.kind) {
    case 'idle':
      return [];
    case 'invalid':
      return [
        el('p', {
          class: 'online-error',
          text: 'This is not a link to a score: it should be https://osu.ppy.sh/scores/ and a number.',
        }),
      ];
    case 'loading':
      return [
        el('p', { class: 'score-link__line' }, [
          el('span', { class: 'spinner' }),
          'Looking up the score on the osu! website…',
        ]),
      ];
    case 'failed': {
      const notFound = stage.error instanceof IpcCallError && stage.error.code === 'NOT_FOUND';
      return [
        el('p', {
          class: 'online-error',
          text: notFound
            ? 'The osu! website has no osu!standard score with this link.'
            : describeError(stage.error),
        }),
      ];
    }
    case 'preview':
    case 'downloading':
      return [scoreLinkCard(stage.preview), beatmapNote(stage.preview)];
    case 'done':
      return [scoreLinkCard(stage.preview), doneNote(stage)];
  }
}

function beatmapNote({ score, beatmap, libraryBeatmap }: ScoreLinkPreview): HTMLElement {
  if (!score.hasReplay) {
    return el('p', {
      class: 'online-error',
      attrs: { 'data-field': 'no-replay' },
      text: 'The osu! website keeps no replay of this score, so it cannot be downloaded.',
    });
  }
  if (libraryBeatmap !== null) {
    return el('p', { class: 'score-link__line', attrs: { 'data-field': 'in-library' } }, [
      icon('check'),
      'The beatmap is in the library: the replay plays right after the download.',
    ]);
  }
  return el('div', { class: 'missing-note', attrs: { 'data-field': 'not-in-library' } }, [
    el('b', {}, [icon('triangle-alert'), 'Beatmap not in the library']),
    el('p', {
      text: 'The replay is downloaded and listed, and plays once you import its beatmap (download it from its page and drop the .osz on the window).',
    }),
    el('div', { class: 'btnrow' }, [websiteLink(beatmap)]),
  ]);
}

function doneNote(stage: Extract<Stage, { kind: 'done' }>): HTMLElement {
  const lead =
    stage.change === 'unchanged'
      ? 'The replay was already in the library.'
      : 'The replay is downloaded and in the library.';
  const rest =
    stage.replay === null
      ? ' It shows in the Replays tab once the library has listed it.'
      : stage.replay.difficulty === null
        ? ' It is listed in the Replays tab; import its beatmap to play it.'
        : ' Play it now, or find it selected in the Replays tab.';
  return el('p', { class: 'score-link__line', attrs: { 'data-field': 'done' } }, [
    icon('circle-check'),
    lead + rest,
  ]);
}
