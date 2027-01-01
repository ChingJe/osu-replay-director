/**
 * A card counting on with real plays (local data): at every moment its values are those of the
 * HUD, and once the play is over they are the replay's own record. Independent of the
 * application are the counts and the longest combo of the replays' headers, and osu-tools' pp:
 * of the whole play, and of the beatmap cut after the objects judged so far.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEFAULT_BOARD_QUERY,
  framesWithUpdates,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  recordPlay,
  scoreSnapshots,
  unstableRate,
} from '@ord/core';
import type { OrdBridge, PlayRecord, SceneData, ScoreSnapshot } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, openHelper } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import {
  playReplayPath,
  readPlaysManifest,
  stableSongsFolder,
} from '../../../test-support/plays-manifest.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { TEST_SAMPLE_SCENE_DATA } from '../../../test-support/sample-play.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from '../src/export/manual-music.ts';
import { playSceneInput } from '../src/export/scene-play.ts';
import { capturingRenderer } from '../src/export/shot-capture.ts';
import type { PlayData } from '../src/playback/load.ts';
import { createPlayGame, createPlaySession, playFrames } from '../src/playback/playback-setup.ts';
import type { PlayParts } from '../src/playback/playback-setup.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { replayRules } from '../src/playback/replay-source.ts';
import { playStartTime } from '../src/playback/start-time.ts';
import { askThrough } from '../src/playback/online-play.ts';
import { loadWidgetSources } from '../src/playback/widget-load.ts';
import type { HudState } from '../src/render/types.ts';
import { buildSceneData, sceneDataAt } from '../src/scenes/build-scene-data.ts';

type Helper = ReturnType<typeof openHelper>;

const TIMEOUT = 900_000;
const MOMENTS = 20;
/** osu-tools computes the cut beatmap on its own; the helper takes it from the whole one. */
const CUT_TOLERANCE = 0.001;

interface Played {
  /** The HUD at `time`, a moment no earlier than the one asked for before. */
  hudAt(time: number): HudState;
  readonly result: SceneData;
  readonly record: PlayRecord;
  readonly snapshots: readonly ScoreSnapshot[];
  readonly header: ReturnType<typeof parseOsr>;
}

/** Plays a replay as the export does, with the helper's pp and a leaderboard made up around them. */
async function load(helper: Helper, replayFile: string, osu: string): Promise<Played> {
  const replay = parseOsr(await readFile(replayFile));
  const rules = replayRules(replay);
  const parsed = parseBeatmap(await readFile(osu, 'utf8'), rules.client);
  const beatmap = processBeatmap(parsed, { mods: rules.mods });
  const data = {
    parsed,
    beatmap,
    backgroundUrl: null,
    skin: { ini: { general: { spinnerFrequencyModulate: true } } },
  } as unknown as PlayData;
  const startTime = playStartTime(beatmap, parsed.general.audioLeadIn);
  const play: PlayParts = {
    data,
    rules,
    replay,
    ...playFrames(beatmap, { replay }, rules, false),
    startTime,
  };
  const game = createPlayGame(play);
  const { events, record } = recordPlay(game, framesWithUpdates(play.frames, rules.updates));
  const bridge = {
    invoke: async (channel: string, request: { mods: []; snapshots: ScoreSnapshot[] }) => ({
      ok: true,
      value:
        channel === 'pp.play'
          ? await helper.ppPlay({ path: osu, mods: request.mods, snapshots: request.snapshots })
          : await helper.ppDifficulty({ path: osu, mods: request.mods }),
    }),
  } as unknown as Pick<OrdBridge, 'invoke'>;
  const loaded = await loadWidgetSources({
    bridge,
    beatmapKey: { setId: 'set', md5: replay.beatmapMd5! },
    parsed,
    beatmap,
    client: rules.client,
    mods: rules.mods,
    clockRate: game.clockRate,
    introStart: startTime,
    events,
    playerName: 'Sample Player',
    playedAt: null,
    utcOffset: null,
    skinName: 'Sample Skin',
    online: { player: TEST_SAMPLE_SCENE_DATA.player.online, beatmap: null, avatars: [] } as never,
    boards: new BoardPool(null, [], rules.client, null, {
      md5: replay.beatmapMd5!,
      playedId: null,
      ask: askThrough(bridge),
    }),
  });
  const top = loaded.performance!.points.reduce((most, { pp }) => Math.max(most, pp), 0);
  const scores = [0.9, 0.6, 0.3].map((share, index) =>
    sampleScore(top * share, { username: `Rival ${index}`, userId: index + 1 }),
  );
  const sources = { ...loaded, boards: () => ({ scores, order: 'pp' as const }) };
  const music = new ManualMusic();
  const { renderer, captured } = capturingRenderer(() => {});
  const session = createPlaySession(play, {
    renderer,
    music,
    hitSounds: SILENT_HIT_SOUNDS,
    widgets: { sources },
  });
  session.prepare(startTime);
  session.begin();
  return {
    hudAt: (time) => {
      music.set(time);
      session.update();
      return captured.frame!.hud;
    },
    result: buildSceneData({
      ...playSceneInput({ play, result: game, record }),
      widgets: sources,
      board: sources.boards(),
      onlineBeatmap: null,
      topPlays: null,
      pictures: [],
    }),
    record,
    snapshots: scoreSnapshots(events, beatmap, rules.client, [...rules.mods]),
    header: replay,
  };
}

/** Checks the card against the HUD at moments all through the play. */
function followsTheHud(played: Played, name: string): void {
  const { record, result } = played;
  const first = played.snapshots[0]!.time;
  const end = record.endTime!;
  let previous = 0;
  for (let k = 1; k <= MOMENTS; k++) {
    const time = first + ((end - first) * k) / (MOMENTS + 1);
    const hud = played.hudAt(time);
    const { play, online } = sceneDataAt(result, hud, DEFAULT_BOARD_QUERY)!;
    const widgets = hud.widgets!;
    const at = `${name}, moment ${k}`;
    const failed = widgets.grade === 'F';
    expect(play, at).toMatchObject({
      score: hud.score,
      accuracy: hud.accuracy,
      counts: hud.judgements,
      maxCombo: hud.maxCombo,
      grade: widgets.grade,
      pp: failed ? null : widgets.pp.current,
    });
    expect(play.unstableRate, at).toBe(unstableRate(record, time));
    // The counts another run of the play noted, judgement by judgement.
    const noted = record.counts.findLast((change) => change.time <= time);
    expect(play.counts, at).toEqual(noted?.counts);
    const { count300, count100, count50, countMiss } = play.counts;
    const judged = count300 + count100 + count50 + countMiss;
    expect(judged, at).toBeGreaterThanOrEqual(previous);
    previous = judged;
    if (!failed) {
      expect(online?.leaderboardRank, at).toBe(
        hud
          .widgetSources!.boards(DEFAULT_BOARD_QUERY)!
          .scores.filter(({ pp }) => pp! > widgets.pp.current!).length + 1,
      );
    }
  }
}

describeWithLocalData(
  'a card counting on with real plays (local data)',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall, LOCAL_FILES.multiplayerFailManifest],
  () => {
    describeRealDataWithHelper('with the real helper', () => {
      let root: string;
      let helper: Helper;

      beforeAll(async () => {
        root = await mkdtemp(path.join(tmpdir(), 'ord-live-values-'));
        helper = openHelper(root);
      });

      afterAll(async () => {
        await helper.close();
        await rm(root, { recursive: true, force: true });
      });

      /** The first plays of the manifest with a client and a speed (its mods), failed or not. */
      const casesOf = async (): Promise<{ name: string; index: number }[]> => {
        const { cases } = await readPlaysManifest();
        const wanted = [
          ['stable', /DT|NC/, false],
          ['lazer', /DT|NC/, false],
          ['stable', /HT/, false],
          ['lazer', /HT/, false],
          ['lazer', /^(NM|HD)$/, false],
          ['stable', /^NM$/, true],
        ] as const;
        return wanted.map(([client, mods, failed]) => ({
          name: `${client} ${mods.source}${failed ? ' failed' : ''}`,
          index: cases.findIndex(
            (entry) =>
              entry.client === client &&
              mods.test(entry.mods) &&
              (entry.failed === true) === failed &&
              // A play with values in its middle, where the manifest has one.
              (failed ||
                entry.partial.length > 0 ||
                !cases.some(
                  (other) =>
                    other.client === client && mods.test(other.mods) && other.partial.length > 0,
                )),
          ),
        }));
      };

      it(
        'shows what the HUD shows, and ends with the replay’s own record',
        async () => {
          const { cases } = await readPlaysManifest();
          let cut = 0;
          for (const { name, index } of await casesOf()) {
            const entry = cases[index]!;
            const osu = path.join(stableSongsFolder(), ...entry.osuPath.split('/'));
            const file = playReplayPath(entry.replayFile);
            const played = await load(helper, file, osu);
            followsTheHud(played, name);

            // The very last moment, before the card turns to the result itself.
            const { play } = sceneDataAt(
              played.result,
              played.hudAt(played.record.endTime!),
              DEFAULT_BOARD_QUERY,
            )!;
            const { n300, n100, n50, miss } = played.header.counts;
            const recorded = { count300: n300, count100: n100, count50: n50, countMiss: miss };
            expect(played.result.play.counts, name).toEqual(recorded);
            expect(played.result.play.maxCombo, name).toBe(played.header.maxCombo);
            if (entry.failed === true) {
              // Stable's record goes on through the fail animation, which the result counts too.
              expect(play.grade, name).toBe('F');
              expect(play.failed, name).toEqual(played.result.play.failed);
              continue;
            }
            // The total alone may be a few points off the one the game recorded.
            const { score: _score, ...rest } = played.result.play;
            expect(play, name).toMatchObject(rest);
            expect(Math.abs(play.pp! / entry.pp - 1), name).toBeLessThan(1e-9);

            // In the middle, the pp osu-tools gives the judgements so far.
            const again = entry.partial.length === 0 ? null : await load(helper, file, osu);
            for (const { objects, pp } of entry.partial) {
              const { time } = played.snapshots.findLast(
                (snapshot) => snapshot.objects === objects,
              )!;
              const middle = sceneDataAt(played.result, again!.hudAt(time), DEFAULT_BOARD_QUERY)!;
              expect(
                Math.abs(middle.play.pp! / pp - 1),
                `${name}, ${objects} objects`,
              ).toBeLessThan(CUT_TOLERANCE);
              cut++;
            }
          }
          expect(cut).toBeGreaterThanOrEqual(4);
        },
        TIMEOUT,
      );

      it(
        'has failed from where a play that went on lost its health',
        async () => {
          const manifestFile = localPath(LOCAL_FILES.multiplayerFailManifest);
          const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as {
            replays: { replayFile: string; beatmapFile: string; continued: boolean }[];
          };
          const entry = manifest.replays.find(({ continued }) => continued)!;
          const folder = path.dirname(manifestFile);
          const played = await load(
            helper,
            path.join(folder, entry.replayFile),
            path.join(folder, entry.beatmapFile),
          );
          const { widgetSources } = played.hudAt(0);
          const failedAt = widgetSources!.markedFailTime!;
          expect(failedAt).toBeLessThan(played.record.endTime!);
          const before = sceneDataAt(
            played.result,
            played.hudAt(failedAt - 1),
            DEFAULT_BOARD_QUERY,
          )!;
          expect([before.play.failed, before.play.grade === 'F']).toEqual([null, false]);
          const later = sceneDataAt(
            played.result,
            played.hudAt(failedAt + 1),
            DEFAULT_BOARD_QUERY,
          )!;
          expect(later.play.grade).toBe('F');
          expect(later.play.pp).toBeNull();
          expect(later.play.failed).toEqual(played.result.play.failed);
          const end = sceneDataAt(
            played.result,
            played.hudAt(played.record.endTime!),
            DEFAULT_BOARD_QUERY,
          )!;
          expect(end.play.counts).toEqual(played.result.play.counts);
          expect(end.play.grade).toBe(played.result.play.grade);
        },
        TIMEOUT,
      );
    });
  },
);
