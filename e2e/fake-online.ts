// Made-up answers of the pp channels and the osu! API for the end-to-end tests, given in the
// main process in place of the real ones (which need the .NET helper and the user's API key).
// The names and numbers are fictional.
import type { LaunchedApp } from './launch.ts';

/** The made-up leaderboard: fictional players and their pp, best first. */
export const LEADERBOARD = [
  ['Fake Rival A', 420],
  ['Fake Rival B', 310],
  ['Fake Rival C', 95],
  ['Fake Rival D', 60],
  ['Fake Rival E', 41],
  ['Fake Rival F', 12],
] as const;

/** The made-up pp of the play after `objects` judged objects (and the star rating). */
export const PP_PER_OBJECT = 20;

/**
 * Answers the pp channels and the osu! API in the main process with made-up data, and every
 * other channel as before. The pp of the play grows by `PP_PER_OBJECT` per judged object.
 */
export async function fakeOnlineAnswers(launchedApp: LaunchedApp): Promise<void> {
  await launchedApp.app.evaluate(
    ({ ipcMain }, { leaderboard, perObject }) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get('ord:invoke')!;
      const statistics = {
        great: 100,
        ok: 2,
        meh: 0,
        miss: 1,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      };
      const answer = (channel: string, request: Record<string, unknown>): unknown => {
        switch (channel) {
          case 'pp.difficulty':
            return {
              starRating: 4.56,
              maxCombo: 8,
              ssPp: 160,
              timedStars: [],
              strains: {
                sectionMs: 400,
                startTime: 0,
                skills: { aim: [1, 3, 4, 2, 5, 3, 1, 2, 4, 6, 2, 1], speed: [1, 2, 1, 3] },
              },
              calculatorVersion: 'test',
            };
          case 'pp.play': {
            const snapshots = request.snapshots as { time: number; objects: number }[];
            const points = snapshots.map((snapshot) => ({
              time: snapshot.time,
              starRating: 1 + snapshot.objects * 0.5,
              pp: snapshot.objects * perObject,
            }));
            const last = points.at(-1)?.pp ?? 0;
            return {
              points,
              finalPp: last,
              fcPp: last + 25,
              ssPp: 160,
              calculatorVersion: 'test',
            };
          }
          case 'osuApi.status':
            return {
              state: 'connected',
              clientId: 1,
              requestsLastMinute: 0,
              requestsPerMinute: 30,
              keychain: 'test',
              checkedAt: 0,
            };
          case 'osuApi.beatmap':
            return { beatmapId: 1, beatmapsetId: 1, status: 'ranked' };
          case 'osuApi.leaderboard':
            return {
              beatmapId: 1,
              mods: [],
              fetchedAt: 0,
              scores: leaderboard.map(([username, pp], index) => ({
                scoreId: index + 1,
                legacyScoreId: null,
                user: { userId: index + 1, username, countryCode: 'NZ', avatarUrl: null },
                beatmapId: 1,
                mods: [],
                statistics,
                maxCombo: 8,
                accuracy: 0.98,
                rank: 'S',
                pp,
                totalScore: 1_000_000 - index * 1000,
                legacyTotalScore: null,
                endedAt: 0,
                passed: true,
                hasReplay: false,
              })),
            };
          case 'osuApi.user':
            return {
              userId: 99,
              username: request.username,
              countryCode: 'TW',
              globalRank: 1284,
              countryRank: 84,
              pp: 5000,
              accuracy: 0.98,
              playCount: 1,
              playTimeSeconds: 1,
              level: 100,
              badges: 0,
              monthlyPlayCounts: [],
              avatarUrl: null,
              fetchedAt: 0,
            };
          default:
            return undefined;
        }
      };
      handlers.set('ord:invoke', (event, channel, request) => {
        const value = answer(String(channel), (request ?? {}) as Record<string, unknown>);
        return value === undefined ? original(event, channel, request) : { ok: true, value };
      });
    },
    { leaderboard: LEADERBOARD, perObject: PP_PER_OBJECT },
  );
}
