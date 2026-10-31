/**
 * What a typical play asks of the osu! API (`test-support/online-flow.ts`): the questions the
 * playback's widgets, the scenes, an export and a thumbnail of another replay ask, each counted
 * once (the API client answers the same question again from its cache), are exactly the flow's;
 * the profile pictures of the player and the 50 players of the leaderboard are asked for once,
 * in one request of the image downloads, and the export asks for none (its job has them).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type {
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  OsuScore,
  OsuUser,
  ReplayInfo,
} from '@ord/core';
import {
  FLOW_BEATMAP_ID,
  FLOW_MD5,
  FLOW_PLAYER,
  FLOW_QUESTIONS,
  flowAvatarUrl,
  flowRivalIds,
} from '../../../test-support/online-flow.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { loadWidgetSources } from '../src/playback/widget-sources.ts';
import type { WidgetSourceInput } from '../src/playback/widget-sources.ts';
import { loadSceneOnline } from '../src/scenes/scene-sources.ts';
import { loadReplayOnline } from '../src/thumbnail/replay-online.ts';

const PLAYER: OsuUser = {
  ...FLOW_PLAYER,
  countryCode: null,
  avatarUrl: flowAvatarUrl(FLOW_PLAYER.userId),
  globalRank: 1000,
  countryRank: 10,
  pp: 5000,
  accuracy: 0.98,
  playCount: 1,
  playTimeSeconds: 1,
  level: 100,
  badges: 0,
  monthlyPlayCounts: [],
  fetchedAt: 0,
};

const BOARD: OsuScore[] = flowRivalIds().map((userId, index) => {
  const score = sampleScore(500 - index, {
    beatmapId: FLOW_BEATMAP_ID,
    userId,
    username: `Fake Rival ${index + 1}`,
  });
  return { ...score, user: { ...score.user, avatarUrl: flowAvatarUrl(userId) } };
});

/** The picture kept for an address: a made-up hash of it. */
function pictureOf(url: string): string {
  return [...url]
    .reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    .toString(16)
    .padStart(8, '0')
    .repeat(8);
}

const ANSWERS: Partial<Record<IpcChannel, (request: never) => unknown>> = {
  'osuApi.status': () => ({ state: 'connected' }),
  'osuApi.beatmap': () => ({ beatmapId: FLOW_BEATMAP_ID, beatmapsetId: 8000001, status: 'ranked' }),
  'osuApi.leaderboard': () => ({
    beatmapId: FLOW_BEATMAP_ID,
    mods: [],
    scores: BOARD,
    fetchedAt: 0,
  }),
  'osuApi.user': () => PLAYER,
  'osuApi.userBest': () => [],
  'osuApi.avatars': (request: { urls: string[] }) => request.urls.map(pictureOf),
};

/** A bridge answering the API's channels with the flow's data (others fail); it logs the calls. */
function flowBridge() {
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.push({ channel, request });
      const answer = ANSWERS[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: answer(request as never) } as IpcResult<never>;
    },
  };
  return { bridge, calls };
}

function widgetInput(bridge: Pick<OrdBridge, 'invoke'>): WidgetSourceInput {
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }));
  const rules = createRules({ client: 'stable', mods: [] });
  return {
    bridge,
    beatmapKey: { setId: 'imported:set', md5: FLOW_MD5 },
    parsed,
    beatmap: processBeatmap(parsed, { mods: rules.mods }),
    client: 'stable',
    mods: rules.mods,
    clockRate: 1,
    introStart: 0,
    events: [],
    playerName: FLOW_PLAYER.username,
    playedAt: null,
    utcOffset: null,
    skinName: 'Skin',
    failTime: null,
    online: true,
  };
}

/** Another replay of the player on the beatmap, which the leaderboard does not list. */
const OTHER_REPLAY = {
  playerName: FLOW_PLAYER.username,
  counts: { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
  maxCombo: 100,
} as ReplayInfo;

afterEach(() => vi.unstubAllGlobals());

describe('the API requests of a typical play', () => {
  it('ask each of the flow’s questions, and the pictures once', async () => {
    const { bridge, calls } = flowBridge();
    vi.stubGlobal('window', { ord: bridge });
    // The playback's widgets, and its scenes from them.
    const preview = await loadWidgetSources(widgetInput(bridge));
    await loadSceneOnline(preview, FLOW_MD5, true);
    // An export of the play, with the pictures the preview had.
    const before = calls.length;
    const exported = await loadWidgetSources({
      ...widgetInput(bridge),
      avatars: preview.avatars,
    });
    await loadSceneOnline(exported, FLOW_MD5, true);
    const exportCalls = calls.slice(before);
    // A thumbnail of another replay of the player on the beatmap (its `.osu` gives the id).
    await loadReplayOnline(OTHER_REPLAY, FLOW_MD5, FLOW_BEATMAP_ID);

    const questions = new Map(
      calls
        .filter((call) => call.channel !== 'osuApi.status' && call.channel !== 'osuApi.avatars')
        .filter((call) => call.channel.startsWith('osuApi.'))
        // What was kept, read without a request.
        .filter((call) => (call.request as { cachedOnly?: boolean }).cachedOnly !== true)
        .map((call) => [JSON.stringify([call.channel, call.request]), call]),
    );
    expect([...questions.keys()].sort()).toEqual(
      FLOW_QUESTIONS.map((question) => JSON.stringify(question)).sort(),
    );

    const downloads = calls.filter((call) => call.channel === 'osuApi.avatars');
    // The preview's (the player and the leaderboard's 50) and the thumbnail's (the player).
    expect(downloads).toHaveLength(2);
    const [all] = downloads.map((call) => (call.request as { urls: string[] }).urls);
    expect(new Set(all)).toEqual(
      new Set([FLOW_PLAYER.userId, ...flowRivalIds()].map(flowAvatarUrl)),
    );
    expect(exportCalls.map((call) => call.channel)).not.toContain('osuApi.avatars');
    expect(exported.avatars).toEqual(preview.avatars);
    expect(preview.avatars).toHaveLength(51);
  });
});
