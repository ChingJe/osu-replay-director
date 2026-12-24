import { CLASSIC_THEME, defaultOptions } from '@ord/core';
import type { FrameScope, LeaderboardRow, Value } from '@ord/core';
import { el } from '../dom.ts';
import { API_SAMPLE, sampleScoreLink } from '../ui/api-sample.ts';
import { sampleCard } from '../ui/api-sample-card.ts';
import {
  SCORE_LINK_PLACEHOLDER,
  downloadLabel,
  lookUpButton,
  scoreLinkCard,
  scoreLinkField,
} from '../ui/score-link-parts.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../render/pack/leaderboard-items.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import type { StillRequest } from '../render/pack/still-pack.ts';

const BOARD_STYLE = 'builtin:leaderboard.classic';

/** The pixels of the leaderboard's picture, more than twice what it is shown at. */
const PICTURE = { width: 640, height: 360 } as const;
const BOARD = { width: 454, height: 350 } as const;
/** The part of the dialog that is shown, px of the dialog. */
const WINDOW = { width: 520, height: 292.5 } as const;
const SVG = 'http://www.w3.org/2000/svg';

const OTHERS: readonly (readonly [name: string, pp: number, accuracy: number, mods: string])[] = [
  ['Maya R.', 642.1, 0.9962, 'HDDT'],
  ['Oliver K.', 611.4, 0.9921, 'DT'],
  ['Hana S.', 598.8, 0.9904, 'HDDT'],
  ['Lucas B.', 571.2, 0.9847, 'HR'],
];

function sampleBoardRows(): LeaderboardRow[] {
  const { play, player } = API_SAMPLE;
  const own = {
    username: player.name,
    pp: play.pp,
    accuracy: play.accuracy,
    mods: play.mods.map((mod) => mod.acronym),
    live: true,
  };
  const others = OTHERS.map(([username, pp, accuracy, mods]) => ({
    username,
    pp,
    accuracy,
    mods: mods.match(/../g) ?? [],
    live: false,
  }));
  return [...others, own]
    .sort((a, b) => (b.pp ?? 0) - (a.pp ?? 0))
    .map((row, at) => ({
      ...row,
      rank: at + 1,
      userId: null,
      score: play.score,
      total: play.score,
      maxCombo: play.maxCombo,
      misses: 0,
      grade: play.grade ?? 'S',
    }));
}

export function boardRequest(): StillRequest | null {
  const style = currentStyles().get(BOARD_STYLE);
  const pack = packSourceOf(BOARD_STYLE);
  if (style === undefined || pack === undefined) return null;
  const rows = sampleBoardRows();
  const values: Readonly<Record<string, Value>> = {
    'leaderboard.rows': leaderboardRowItems(rows, null, API_SAMPLE.play.client),
    'leaderboard.rowMods': leaderboardRowMods(rows, null),
    'leaderboard.liveRank': rows.find((row) => row.live)?.rank ?? null,
    'leaderboard.order': 'pp',
    'leaderboard.filter': '',
  };
  return {
    pack,
    options: { ...defaultOptions(style.options), listMode: 'top', rows: rows.length },
    theme: CLASSIC_THEME,
    pictures: { identity: 'none', of: () => null },
    fill: (scope: FrameScope) => {
      scope.values = new Map(Object.entries(values));
      scope.time = 0;
      scope.play = null;
    },
    inputs: values,
    size: BOARD,
  };
}

function boardPicture(): HTMLElement {
  const canvas = el('canvas', {
    attrs: { width: String(PICTURE.width), height: String(PICTURE.height) },
  });
  const context = canvas.getContext('2d');
  const request = boardRequest();
  if (context === null || request === null) return canvas;
  stillPack()
    .picture(request, () => canvas.isConnected)
    .then((picture) => {
      if (picture === null) return;
      const { width, height } = BOARD;
      context.drawImage(picture, (PICTURE.width - width) / 2, (PICTURE.height - height) / 2);
    })
    .catch((error: unknown) => console.warn('A picture of the settings was not drawn.', error));
  return canvas;
}

/** The `Paste score link…` dialog with a score looked up, without its title and its explanation. */
export function scoreLinkWindow(): HTMLElement {
  const link = el('input', { attrs: { type: 'text', value: SCORE_LINK_PLACEHOLDER } });
  return el('div', { class: 'api-adds__window' }, [
    el('div', { class: 'dialog__body' }, [
      scoreLinkField(link, lookUpButton()),
      scoreLinkCard(sampleScoreLink()),
    ]),
    el('div', { class: 'dialog__foot' }, [
      el('button', { class: 'btn', text: 'Close', attrs: { type: 'button' } }),
      el('button', { class: 'btn btn--primary', attrs: { type: 'button' } }, downloadLabel()),
    ]),
  ]);
}

/** `content`, laid out in a box of `WINDOW` and drawn as large as the frame it is in. */
function scaled(content: HTMLElement): Element {
  const { width, height } = WINDOW;
  const drawing = document.createElementNS(SVG, 'svg');
  drawing.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const box = document.createElementNS(SVG, 'foreignObject');
  box.setAttribute('width', String(width));
  box.setAttribute('height', String(height));
  box.append(content);
  drawing.append(box);
  return drawing;
}

// Text drawn before the fonts are loaded would be kept in a fallback font.
function figure(name: string, caption: string, picture: () => Element): HTMLElement {
  const frame = el('div', {
    class: 'api-adds__picture',
    attrs: { 'aria-hidden': 'true', inert: '' },
  });
  void loadHudFont()
    .catch((error: unknown) => console.warn('The fonts of the pictures did not load.', error))
    .then(() => frame.append(picture()));
  return el('figure', { attrs: { 'data-api-adds': name } }, [
    frame,
    el('figcaption', { text: caption }),
  ]);
}

export function apiAdds(): HTMLElement {
  return el('div', { class: 'api-adds' }, [
    figure('cards', 'Avatars, ranks and play history on the cards', () => sampleCard(true)),
    figure('leaderboard', 'The osu! website’s leaderboard', boardPicture),
    figure('score-link', 'Replays from a score link', () => scaled(scoreLinkWindow())),
  ]);
}
