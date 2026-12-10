/**
 * The "Paste score link…" dialog: the user pastes a link to a score on the osu! website, the
 * dialog shows what it names (`osuApi.scoreLink`: the player, grade, mods, accuracy, combo, pp,
 * the beatmap and whether the library has it), and "Download replay" downloads the replay and
 * imports it into the library (`osuApi.downloadReplay`; a replay the library already has is not
 * downloaded again). The imported replay is then selected in the library, and Play plays it
 * when the library has its beatmap. Without the API the field is turned off and the dialog says
 * how to set the API up.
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
import { statusText, websiteLink } from '../detail/leaderboard-tab.ts';
import { formatAccuracyPercent, formatPp, gradeBadge, modBadges } from '../lists/library-parts.ts';
import { describeError } from '../../messages.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { formatCount } from '../../text-format.ts';

export interface ScoreLinkDialogOptions {
  readonly api: ApiAccess;
  /**
   * The replay `id` was imported: selects it in the library once listed, and resolves to it
   * (null when it is not listed within a few seconds; the result is shown anyway).
   */
  reveal(id: string): Promise<IndexedReplay | null>;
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
  const { body, footer, close } = openDialog({
    title: 'Paste score link',
    name: 'score-link',
    size: 'md',
  });
  const usable = options.api.usable;
  const input = el('input', {
    attrs: {
      id: 'score-link-input',
      type: 'url',
      placeholder: 'https://osu.ppy.sh/scores/…',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Score link',
    },
  });
  input.disabled = !usable;
  const lookUp = el(
    'button',
    { class: 'btn', attrs: { type: 'button', 'data-action': 'score-look-up' } },
    [icon('search'), 'Look up'],
  );
  lookUp.disabled = !usable;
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
      text: 'Paste the link of a score on the osu! website, such as https://osu.ppy.sh/scores/1234567890. Its replay is downloaded into the library.',
    }),
    el('div', { class: 'score-link__field' }, [
      el('label', { class: 'input' }, [icon('link'), input]),
      lookUp,
      helpButton('score-link'),
    ]),
    usable ? result : apiSetupNote(options.api.state, 'Downloading a replay from a score link'),
  );

  let stage: Stage = { kind: 'idle' };
  /** Numbers the look-ups; only the latest one is shown. */
  let asked = 0;
  const set = (next: Stage): void => {
    stage = next;
    render();
  };

  /** The link last asked about; asked again only after a failure. */
  let askedText: string | null = null;
  const ask = (): void => {
    const text = input.value.trim();
    if (text === askedText && stage.kind !== 'failed') return;
    askedText = null;
    if (text === '' || parseScoreLink(text) === null) {
      set({ kind: text === '' ? 'idle' : 'invalid' });
      return;
    }
    askedText = text;
    const number = ++asked;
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
      const replay = await options.reveal(imported.id);
      set({ kind: 'done', preview, change: imported.change, replay });
    } catch (error) {
      set({ kind: 'failed', error });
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
          : [icon('download'), 'Download replay']),
    );
    primary.disabled = !(playable || (stage.kind === 'preview' && stage.preview.score.hasReplay));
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
          text: 'This is not a link to a score: it should look like https://osu.ppy.sh/scores/1234567890.',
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
      return [scoreCard(stage.preview), beatmapNote(stage.preview)];
    case 'done':
      return [scoreCard(stage.preview), doneNote(stage)];
  }
}

function scoreCard({ score, beatmap }: ScoreLinkPreview): HTMLElement {
  const fact = (label: string, value: string): HTMLElement =>
    el('div', { attrs: { 'data-stat': label } }, [
      el('div', { class: 'stat__key', text: label }),
      el('div', { class: 'stat__value', text: value }),
    ]);
  return el('div', { class: 'score-link__card', attrs: { 'data-score': String(score.scoreId) } }, [
    el('div', { class: 'score-link__who' }, [
      gradeBadge(score.rank, true),
      el('div', {}, [
        el('b', { text: score.user.username, attrs: { 'data-field': 'player' } }),
        el('div', {
          class: 'faint',
          text: [score.user.countryCode, formatReplayDate(score.endedAt)]
            .filter((part) => part !== null)
            .join(' · '),
        }),
      ]),
      modBadges(score.mods),
    ]),
    el('div', {
      class: 'score-link__beatmap',
      text: `${beatmap.artist} - ${beatmap.title} [${beatmap.version}]`,
      attrs: { 'data-field': 'beatmap' },
    }),
    el('div', {
      class: 'faint',
      text: `mapped by ${beatmap.creator} · ${statusText(beatmap.status)}`,
    }),
    el('div', { class: 'detail__stats score-link__stats' }, [
      fact('Accuracy', formatAccuracyPercent(score.accuracy, 'lazer')),
      fact('Combo', `${formatCount(score.maxCombo)}x`),
      fact('Miss', String(score.statistics.miss)),
      fact('pp', formatPp(score.pp)),
    ]),
  ]);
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
