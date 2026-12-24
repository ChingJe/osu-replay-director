/**
 * "Look up on osu!" for a replay whose beatmap is not in the library: asks the website for the
 * difficulty with the replay's beatmap MD5 (`osuApi.beatmap`) and shows its name, mapper and
 * state with a link to its page, which opens in the system's browser. The beatmap itself is
 * not downloaded; the user gets it from the website. Shown only while the API is set up.
 *
 * Answers are kept by MD5 for as long as the library screen stays.
 */

import type { OsuBeatmap } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { icon } from '../../ui/icons.ts';
import type { ApiAccess } from './api-access.ts';
import { statusText } from '../../ui/score-parts.ts';
import { websiteLink } from '../detail/leaderboard-tab.ts';
import { describeError } from '../../messages.ts';

type LookupState =
  | { kind: 'loading' }
  | { kind: 'found'; beatmap: OsuBeatmap }
  | { kind: 'notOnWebsite' }
  | { kind: 'failed'; error: unknown };

export class BeatmapLookup {
  private readonly api: ApiAccess;
  private readonly states = new Map<string, LookupState>();
  /**
   * The element showing a lookup, and its MD5: only the last one made (the replay panel shows
   * one at a time), so that nothing is kept for every replay the panel has shown.
   */
  private shown: { readonly md5: string; readonly element: HTMLElement } | null = null;

  constructor(api: ApiAccess) {
    this.api = api;
  }

  /** The lookup for `md5`: its button, or what the website said; null without the API. */
  element(md5: string): HTMLElement | null {
    if (!this.api.usable) return null;
    const element = el('div', { class: 'beatmap-lookup', attrs: { id: 'beatmap-lookup' } });
    this.shown = { md5, element };
    this.render(md5, element);
    return element;
  }

  private lookUp(md5: string): void {
    this.update(md5, { kind: 'loading' });
    call('osuApi.beatmap', { md5 }).then(
      ({ value: beatmap }) =>
        this.update(md5, beatmap === null ? { kind: 'notOnWebsite' } : { kind: 'found', beatmap }),
      (error: unknown) => this.update(md5, { kind: 'failed', error }),
    );
  }

  private update(md5: string, state: LookupState): void {
    this.states.set(md5, state);
    const { shown } = this;
    if (shown?.md5 === md5 && shown.element.isConnected) this.render(md5, shown.element);
  }

  private render(md5: string, element: HTMLElement): void {
    const state = this.states.get(md5);
    element.dataset.state = state?.kind ?? 'idle';
    const lookUp = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'look-up' } },
      [icon('external-link'), state === undefined ? 'Look up on osu!' : 'Look up again'],
    );
    lookUp.addEventListener('click', () => this.lookUp(md5));
    switch (state?.kind) {
      case undefined:
        element.replaceChildren(lookUp);
        return;
      case 'loading':
        element.replaceChildren(
          el('span', { class: 'beatmap-lookup__line' }, [
            el('span', { class: 'spinner' }),
            'Looking up the beatmap on the osu! website…',
          ]),
        );
        return;
      case 'notOnWebsite':
        element.replaceChildren(
          el('p', {
            text: 'The osu! website has no beatmap with this MD5: it was never uploaded, or the file was changed since the replay was played.',
          }),
          lookUp,
        );
        return;
      case 'failed':
        element.replaceChildren(
          el('p', { class: 'online-error', text: describeError(state.error) }),
          lookUp,
        );
        return;
      case 'found': {
        const { beatmap } = state;
        element.replaceChildren(
          el('div', { class: 'beatmap-lookup__found' }, [
            el('b', {
              text: `${beatmap.artist} - ${beatmap.title} [${beatmap.version}]`,
              attrs: { 'data-field': 'online-beatmap' },
            }),
            el('span', {
              class: 'faint',
              text: `mapped by ${beatmap.creator} · ${capitalise(statusText(beatmap.status))}`,
            }),
          ]),
          el('p', {
            class: 'faint',
            text: 'Download it from its page and drop the .osz on the window to play the replay.',
          }),
          websiteLink(beatmap),
        );
      }
    }
  }
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
