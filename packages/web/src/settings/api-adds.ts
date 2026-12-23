import { Texture } from 'pixi.js';
import { CLASSIC_THEME, SAMPLE_SCENE_DATA, defaultOptions } from '@ord/core';
import type { FrameScope, ImageRef, LeaderboardRow, OptionValues, Value } from '@ord/core';
import { el } from '../dom.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../render/pack/leaderboard-items.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import type { StillPictures, StillRequest } from '../render/pack/still-pack.ts';

const PLAYER_STYLE = 'builtin:playerInfo.classic';
const BOARD_STYLE = 'builtin:leaderboard.classic';

/** The pixels of a picture, more than twice what it is shown at, and the styles in it. */
const PICTURE = { width: 640, height: 360 } as const;
const PLAYER = { x: 32, y: 16, width: 800, height: 192 } as const;
const BOARD = { x: 14, y: 5, width: 454, height: 350 } as const;

const OTHERS: readonly (readonly [name: string, pp: number, accuracy: number, mods: string])[] = [
  ['Maya R.', 642.1, 0.9962, 'HDDT'],
  ['Oliver K.', 611.4, 0.9921, 'DT'],
  ['Hana S.', 598.8, 0.9904, 'HDDT'],
  ['Lucas B.', 571.2, 0.9847, 'HR'],
];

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

type Values = Readonly<Record<string, Value>>;

function requestOf(
  styleId: string,
  size: StillRequest['size'],
  values: Values,
  options: OptionValues = {},
  pictures: StillPictures = { identity: 'none', of: () => null },
): StillRequest | null {
  const style = currentStyles().get(styleId);
  const pack = packSourceOf(styleId);
  if (style === undefined || pack === undefined) return null;
  return {
    pack,
    options: { ...defaultOptions(style.options), ...options },
    theme: CLASSIC_THEME,
    pictures,
    fill: (scope: FrameScope) => {
      scope.values = new Map(Object.entries(values));
      scope.time = 0;
      scope.play = null;
    },
    inputs: values,
    size: { width: size.width, height: size.height },
  };
}

export function boardRequest(): StillRequest | null {
  const rows = sampleBoardRows();
  return requestOf(
    BOARD_STYLE,
    BOARD,
    {
      'leaderboard.rows': leaderboardRowItems(rows, null, SAMPLE_SCENE_DATA.play.client),
      'leaderboard.rowMods': leaderboardRowMods(rows, null),
      'leaderboard.liveRank': rows.find((row) => row.live)?.rank ?? null,
      'leaderboard.order': 'pp',
      'leaderboard.filter': '',
    },
    { listMode: 'top', rows: rows.length },
  );
}

function drawAvatar(): HTMLCanvasElement {
  const canvas = el('canvas', { attrs: { width: '256', height: '256' } });
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#2f5d8a';
  context.fillRect(0, 0, 256, 256);
  for (const [x, y, radius, colour] of [
    [168, 88, 40, '#f4d58d'],
    [60, 290, 130, '#3f8f7a'],
    [210, 310, 130, '#24584d'],
  ] as const) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

function avatarPictures(): StillPictures {
  let texture: Texture | null = null;
  return {
    identity: 'sample-avatar',
    of: () => {
      texture ??= Texture.from(drawAvatar(), true);
      return { texture, slice: null };
    },
    release: () => {
      texture?.destroy(true);
      texture = null;
    },
  };
}

export function playerRequest(): StillRequest | null {
  const { name, online } = SAMPLE_SCENE_DATA.player;
  const avatar: ImageRef = { kind: 'image', source: 'avatar', id: 'sample' };
  return requestOf(
    PLAYER_STYLE,
    PLAYER,
    {
      // The style draws nothing until the length of the play is known.
      'progress.total': SAMPLE_SCENE_DATA.beatmap.lengthMs,
      'player.name': name,
      'player.avatar': avatar,
      'player.country': online?.countryCode ?? null,
      'player.globalRank': online?.globalRank ?? null,
    },
    {},
    avatarPictures(),
  );
}

function drawBestScores(context: CanvasRenderingContext2D): void {
  context.textBaseline = 'middle';
  for (const [i, score] of (SAMPLE_SCENE_DATA.online?.topPlays ?? []).slice(0, 2).entries()) {
    const y = 224 + i * 62;
    context.fillStyle = '#1b2029';
    context.fillRect(32, y, 576, 54);
    context.font = '600 30px Inter, sans-serif';
    context.fillStyle = '#f3f5f9';
    context.textAlign = 'left';
    context.fillText(score.beatmap?.title ?? '', 48, y + 28);
    context.fillStyle = '#7cc4ff';
    context.textAlign = 'right';
    context.fillText(`${Math.round(score.pp ?? 0)}pp`, 592, y + 28);
  }
}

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

function stylePicture(
  request: StillRequest | null,
  at: { readonly x: number; readonly y: number },
  drawRest: (context: CanvasRenderingContext2D) => void,
): HTMLElement {
  const canvas = el('canvas', {
    attrs: { width: String(PICTURE.width), height: String(PICTURE.height) },
  });
  const context = canvas.getContext('2d');
  if (context === null || request === null) return canvas;
  stillPack()
    .picture(request, () => canvas.isConnected)
    .then((picture) => {
      if (picture === null) return;
      drawRest(context);
      context.drawImage(picture, at.x, at.y);
    })
    .catch((error: unknown) => console.warn('A picture of the settings was not drawn.', error));
  return canvas;
}

function linkPicture(): HTMLElement {
  const { player, beatmap } = SAMPLE_SCENE_DATA;
  return el('div', { class: 'api-adds__link' }, [
    el('span', { class: 'api-adds__field mono', text: 'osu.ppy.sh/scores/…' }),
    el('span', { class: 'api-adds__score', text: `${player.name} · ${beatmap.title}` }),
    el('span', { class: 'api-adds__button', text: 'Download replay' }),
  ]);
}

// Text drawn before the fonts are loaded would be kept in a fallback font.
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

export function apiAdds(): HTMLElement {
  return el('div', { class: 'api-adds' }, [
    figure('cards', 'Avatars, country, ranks and best scores on the cards', () =>
      stylePicture(playerRequest(), PLAYER, drawBestScores),
    ),
    figure('leaderboard', 'Leaderboards beside the gameplay', () =>
      stylePicture(boardRequest(), BOARD, drawCircles),
    ),
    figure('score-link', 'Replays from a score link', linkPicture),
  ]);
}
