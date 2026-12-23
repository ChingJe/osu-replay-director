import { CLASSIC_THEME, SAMPLE_SCENE_DATA, defaultOptions, themeAfterStyleChange } from '@ord/core';
import type { FrameScope, LeaderboardRow, Value } from '@ord/core';
import { el } from '../dom.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../render/pack/leaderboard-items.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import type { StillRequest } from '../render/pack/still-pack.ts';
import { sceneStillThumb } from '../studio/style/scene-still-thumb.ts';

const CARD_STYLE = 'builtin:playerCard.arc';
const BOARD_STYLE = 'builtin:leaderboard.classic';

/** The pixels of the board's picture, twice what it is shown at, and the board in it. */
const PICTURE = { width: 640, height: 360 } as const;
const BOARD = { x: 14, y: 5, width: 454, height: 350 } as const;

// osu! names have no full stops: nobody's name is on the board.
const OTHERS: readonly (readonly [name: string, pp: number, accuracy: number, mods: string])[] = [
  ['Maya R.', 642.1, 0.9962, 'HDDT'],
  ['Oliver K.', 611.4, 0.9921, 'DT'],
  ['Hana S.', 598.8, 0.9904, 'HDDT'],
  ['Lucas B.', 571.2, 0.9847, 'HR'],
];

/** The board of the made-up play: its row among four invented ones, best first. */
function sampleBoardRows(): LeaderboardRow[] {
  const { play, player } = SAMPLE_SCENE_DATA;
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

/** What the leaderboard's style reads to draw `rows`. */
function boardFill(rows: readonly LeaderboardRow[]): (scope: FrameScope) => void {
  const values = new Map<string, Value>([
    ['leaderboard.rows', leaderboardRowItems(rows, null, SAMPLE_SCENE_DATA.play.client)],
    ['leaderboard.rowMods', leaderboardRowMods(rows, null)],
    ['leaderboard.liveRank', rows.find((row) => row.live)?.rank ?? null],
    ['leaderboard.order', 'pp'],
    ['leaderboard.filter', ''],
  ]);
  return (scope) => {
    scope.values = values;
    scope.time = 0;
    scope.play = null;
  };
}

/** A few circles of a beatmap, for the board to stand beside. */
function drawCircles(context: CanvasRenderingContext2D): void {
  context.lineWidth = 5;
  context.strokeStyle = '#f0f0f0';
  for (const [x, y, colour] of [
    [532, 96, '#4aa3df'],
    [588, 176, '#4aa3df'],
    [530, 262, '#c9611e'],
  ] as const) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(x, y, 32, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
}

/** The leaderboard as a still picture; null without the style. */
export function boardRequest(): StillRequest | null {
  const style = currentStyles().get(BOARD_STYLE);
  const pack = packSourceOf(BOARD_STYLE);
  if (style === undefined || pack === undefined) return null;
  const rows = sampleBoardRows();
  return {
    pack,
    options: { ...defaultOptions(style.options), listMode: 'top', rows: rows.length },
    theme: CLASSIC_THEME,
    pictures: { identity: 'none', of: () => null },
    fill: boardFill(rows),
    inputs: { rows },
    size: BOARD,
  };
}

async function paintBoard(canvas: HTMLCanvasElement): Promise<void> {
  const context = canvas.getContext('2d');
  const request = boardRequest();
  if (context === null || request === null) return;
  const picture = await stillPack().picture(request, () => canvas.isConnected);
  if (picture === null) return;
  drawCircles(context);
  context.drawImage(picture, BOARD.x, BOARD.y);
}

function cardPicture(): HTMLElement {
  const style = currentStyles().get(CARD_STYLE);
  return style === undefined
    ? el('div')
    : sceneStillThumb(style, null, themeAfterStyleChange(CLASSIC_THEME, CARD_STYLE), null);
}

function boardPicture(): HTMLElement {
  const canvas = el('canvas', {
    attrs: { width: String(PICTURE.width), height: String(PICTURE.height) },
  });
  void paintBoard(canvas).catch((error: unknown) =>
    console.warn('The picture of the leaderboard could not be drawn.', error),
  );
  return canvas;
}

function linkPicture(): HTMLElement {
  const { player, beatmap } = SAMPLE_SCENE_DATA;
  return el('div', { class: 'api-adds__link' }, [
    el('span', { class: 'api-adds__field mono', text: 'osu.ppy.sh/scores/1234567890' }),
    el('span', { class: 'api-adds__score', text: `${player.name} · ${beatmap.title}` }),
    el('span', { class: 'api-adds__button', text: 'Download replay' }),
  ]);
}

/** A figure whose picture is drawn once the fonts of the video are there. */
function figure(name: string, caption: string, picture: () => HTMLElement): HTMLElement {
  const frame = el('div', { class: 'api-adds__picture', attrs: { 'aria-hidden': 'true' } });
  void loadHudFont()
    .catch((error: unknown) => console.warn('The fonts of the pictures did not load.', error))
    .then(() => frame.append(picture()));
  return el('figure', { attrs: { 'data-api-adds': name } }, [
    frame,
    el('figcaption', { text: caption }),
  ]);
}

/** What the osu! API adds to a video, in three pictures of a made-up play. */
export function apiAdds(): HTMLElement {
  return el('div', { class: 'api-adds' }, [
    figure('cards', 'Avatars, country, ranks and best scores on the cards', cardPicture),
    figure('leaderboard', 'Leaderboards beside the gameplay', boardPicture),
    figure('score-link', 'Replays from a score link', linkPicture),
  ]);
}
