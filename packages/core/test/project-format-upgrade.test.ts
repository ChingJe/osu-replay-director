/**
 * What upgrading a project and a layout preset that 0.2.2 saved does. The files in
 * `fixtures/v0.2.2` start from what that version's own code makes (a new project, a built-in
 * layout preset) from made-up data, and a script then edited the stored options the way a user or an
 * older version would have left them: two leaderboards that disagree, a first leaderboard on the
 * second track, no leaderboard at all, a filter by the replay's mods, and (the options the styles
 * gained since 0.1.0 removed, the Arc dimming of 0.1.0 put back) a project and a preset as 0.1.0
 * stored them. Those last edits are made by hand on 0.2.2's output, not by 0.1.0's code. The upgrade
 * must leave every video the same: what each clip ranks the play among is what the first leaderboard
 * of 0.2.2 asked for.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { describe, expect, it } from 'vitest';
import {
  BOARD_DATA_KEYS,
  BUILTIN_STYLES,
  boardQueryFromOptions,
  DEFAULT_YOUTUBE_TEMPLATES,
  boardQueryOf,
  parseExportJob,
  readLayoutPresetJson,
  upgradeStoredProject,
} from '../src/index.ts';
import type { BoardQuery } from '../src/index.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { upgradedStoredYoutube } from '../src/project-format/youtube-step.ts';

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/v0.2.2/${name}`, import.meta.url)), 'utf-8'),
  );

const PROJECTS = [
  'project-two-leaderboards.json',
  'project-leaderboard-on-second-track.json',
  'project-no-leaderboard.json',
  'project-filtered-by-replay-mods.json',
  'project-stored-by-0-1-0.json',
];

// The fixtures are read from outside the types: a clip's fields are what the test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const upgrade = (project: unknown): Json =>
  upgradeStoredProject(project, 1, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  }) as Json;

/** Every clip of the video tracks with the type or card it is, and the track it is on. */
function clipsOf(
  project: Json,
): { clip: Json; type: string; trackIndex: number; trackOn: boolean }[] {
  return (project.timeline.video as Json[]).flatMap((track, trackIndex) =>
    (track.clips as Json[]).flatMap((clip) =>
      clip.kind === 'element' || clip.kind === 'scene'
        ? [
            {
              clip,
              type: (clip.type ?? clip.scene) as string,
              trackIndex,
              trackOn: !track.disabled,
            },
          ]
        : [],
    ),
  );
}

/**
 * What 0.2.2 asked of the website for the whole video, written out here on its own: the order, the
 * size and the mods filter of the first leaderboard that is on (by start, then by the lower track),
 * the global leaderboard by pp without one.
 */
function whatTheFirstLeaderboardAsked(project: Json): BoardQuery {
  const boards = clipsOf(project)
    .filter((entry) => entry.type === 'leaderboard' && entry.trackOn && !entry.clip.disabled)
    .sort((a, b) => a.clip.start - b.clip.start || a.trackIndex - b.trackIndex);
  const first = boards[0]?.clip.options as Json | undefined;
  if (first === undefined) {
    return boardQueryFromOptions({ order: 'pp', boardSize: '100' });
  }
  return boardQueryFromOptions({ ...first, order: first.order ?? 'score' });
}

/** The ranking options the clip's style has, so that a clip of a style without them is told apart. */
const hasData = (styleId: string): boolean =>
  BOARD_DATA_KEYS.every((key) =>
    BUILTIN_STYLES.get(styleId)?.options.some((spec) => spec.key === key),
  );

describe('upgrading a project written by 0.2.2', () => {
  for (const name of PROJECTS) {
    describe(name, () => {
      const stored = read(name) as Json;
      const before = JSON.stringify(stored);
      const upgraded = upgrade(stored);
      const asked = whatTheFirstLeaderboardAsked(stored);

      it('does not change what it was given', () => {
        expect(JSON.stringify(stored)).toBe(before);
      });

      it('gives every clip that ranks the play the board the first leaderboard asked for', () => {
        const styled = clipsOf(upgraded).filter(
          (entry) => entry.type === 'leaderboard' || hasData(entry.clip.styleId),
        );
        expect(styled.length).toBeGreaterThan(0);
        for (const { clip, type } of styled) {
          const query = boardQueryOf(BUILTIN_STYLES, {
            shape: 'horizontal',
            type: type as never,
            styleId: clip.styleId,
            options: clip.options,
          });
          // 0.2.2 had no source of the scores to choose.
          const source = type === 'leaderboard' ? { scoresFrom: 'unset', leaderboard: true } : {};
          expect(query, `${type} ${clip.id}`).toEqual({ ...asked, ...source });
        }
        const thumbnail = boardQueryOf(BUILTIN_STYLES, {
          shape: 'horizontal',
          type: 'thumbnail',
          styleId: upgraded.thumbnail.styleId,
          options: upgraded.thumbnail.options,
        });
        expect(thumbnail).toEqual(asked);
        for (const choice of upgraded.scenes.results as Json[]) {
          expect(
            boardQueryOf(BUILTIN_STYLES, {
              shape: 'horizontal',
              type: 'results',
              styleId: choice.styleId,
              options: choice.options,
            }),
          ).toEqual(asked);
        }
      });

      it('writes the board into nothing that does not rank the play', () => {
        for (const { clip, type } of clipsOf(upgraded)) {
          if (type === 'leaderboard' || hasData(clip.styleId)) continue;
          for (const key of BOARD_DATA_KEYS)
            expect(clip.options, `${type} ${key}`).not.toHaveProperty(key);
        }
      });

      it('changes nothing else: without the options of those clips it is what it was', () => {
        const strip = (project: Json): Json => {
          const copy = JSON.parse(JSON.stringify(project)) as Json;
          const wipe = (options: Json): void => {
            for (const key of [
              ...BOARD_DATA_KEYS,
              'order',
              'otherRows',
              'otherRowsLook',
              'credit',
              'showMods',
              'countryAs',
              'exit',
            ])
              delete options[key];
          };
          for (const { clip } of clipsOf(copy)) wipe(clip.options);
          for (const list of Object.values(copy.scenes) as Json[][]) {
            for (const choice of list) wipe(choice.options);
          }
          wipe(copy.thumbnail.options);
          // The theme moved from the project to its clips, the new-card looks and the thumbnail
          // (see the test of that step).
          delete copy.theme;
          delete copy.thumbnail.theme;
          for (const list of Object.values(copy.scenes) as Json[][]) {
            for (const choice of list) delete choice.theme;
          }
          for (const track of copy.timeline.video as Json[]) {
            for (const clip of track.clips as Json[]) delete clip.theme;
          }
          // The levels of the game sound moved from the tracks to the clips (see the test of that step).
          for (const track of copy.timeline.audio as Json[]) {
            delete track.stems;
            for (const clip of track.clips as Json[]) delete clip.stems;
          }
          // The skin and the gameplay look moved from the project to its playfield and game sound
          // clips, and Skip intro stayed (see the test of that step).
          // What the upgrade notes of looks older than an option.
          delete copy.madeChanges;
          delete copy.skinId;
          delete copy.gameplay;
          delete copy.skipIntro;
          // Auto's play, which the settings gave a version-1 project, is written into it (see the
          // test of that step).
          delete copy.auto;
          for (const track of copy.timeline.video as Json[]) {
            for (const clip of track.clips as Json[]) delete clip.look;
          }
          for (const track of copy.timeline.audio as Json[]) {
            for (const clip of track.clips as Json[]) delete clip.ignoreBeatmapHitsounds;
          }
          return copy;
        };
        expect(strip(upgraded)).toEqual(strip(stored));
      });

      it('is the same once upgraded: a project of the current version is let through', () => {
        expect(
          upgradeStoredProject(upgraded, 2, {
            styles: BUILTIN_STYLES,
            accent: CLASSIC_THEME.accent,
            auto: null,
          }),
        ).toBe(upgraded);
      });
    });
  }

  it('reads the two leaderboards that disagree as the first one says', () => {
    const upgraded = upgrade(read('project-two-leaderboards.json'));
    const boards = clipsOf(upgraded).filter((entry) => entry.type === 'leaderboard');
    expect(boards).toHaveLength(2);
    for (const { clip } of boards) {
      expect(clip.options).toMatchObject({
        order: 'score',
        boardSize: '50',
        modsMode: 'custom',
        modsCombos: 'HR',
        modsHd: false,
      });
    }
  });

  it('takes the earlier of two leaderboards whatever track it is on', () => {
    const upgraded = upgrade(read('project-leaderboard-on-second-track.json'));
    for (const { clip } of clipsOf(upgraded).filter((entry) => entry.type === 'leaderboard')) {
      expect(clip.options).toMatchObject({ order: 'score', boardSize: '50' });
    }
  });

  it('gives the cards and the thumbnail of a video without a leaderboard the global board by pp', () => {
    const upgraded = upgrade(read('project-no-leaderboard.json'));
    const results = clipsOf(upgraded).find((entry) => entry.type === 'results')!;
    expect(results.clip.options).toMatchObject({
      order: 'pp',
      boardSize: '100',
      modsMode: 'global',
    });
    expect(upgraded.thumbnail.options).toMatchObject({
      order: 'pp',
      boardSize: '100',
      modsMode: 'global',
    });
  });

  it('does not count a leaderboard that is off, on a track that is off or disabled, as the first', () => {
    const stored = read('project-two-leaderboards.json') as Json;
    const [first, second] = clipsOf(stored).filter((entry) => entry.type === 'leaderboard');
    first!.clip.disabled = true;
    const upgraded = upgrade(stored);
    expect(
      boardQueryFromOptions(clipsOf(upgraded).find((e) => e.type === 'results')!.clip.options),
    ).toEqual(boardQueryFromOptions(second!.clip.options));
    first!.clip.disabled = false;
    (stored.timeline.video as Json[])[second!.trackIndex]!.disabled = true;
    // The track of both is the same: with it off no leaderboard counts at all.
    const none = upgrade(stored);
    expect(
      boardQueryFromOptions(clipsOf(none).find((e) => e.type === 'results')!.clip.options),
    ).toEqual({ ...boardQueryFromOptions({}), order: 'pp' });
  });

  it('reads a first leaderboard in a style 0.2.2 did not have as it drew it: by score, listing 100', () => {
    const stored = read('project-two-leaderboards.json') as Json;
    const [first] = clipsOf(stored).filter((entry) => entry.type === 'leaderboard');
    first!.clip.styleId = 'pack:leaderboard.not-installed';
    first!.clip.options = { order: 'pp', boardSize: '50', modsMode: 'replay' };
    const upgraded = upgrade(stored);
    const results = clipsOf(upgraded).find((entry) => entry.type === 'results')!;
    expect(results.clip.options).toMatchObject({
      order: 'score',
      boardSize: '100',
      modsMode: 'replay',
    });
  });

  it('writes the value the look had before an option existed, once', () => {
    const upgraded = upgrade(read('project-stored-by-0-1-0.json'));
    const board = clipsOf(upgraded).find((entry) => entry.type === 'leaderboard')!;
    expect(board.clip.options).toMatchObject({ order: 'score', otherRows: 100 });
    // The look the Arc leaderboard dimmed its other rows by is gone with its option.
    expect(board.clip.options).not.toHaveProperty('otherRowsLook');
    for (const entry of clipsOf(upgraded).filter((e) => e.type === 'results')) {
      expect(entry.clip.options).toMatchObject({ credit: false });
    }
    for (const choice of upgraded.scenes.results as Json[]) {
      expect(choice.options).toMatchObject({ credit: false });
    }
  });

  it('keeps a classic leaderboard of 0.2.2 without the mods it did not write', () => {
    const upgraded = upgrade(read('project-two-leaderboards.json'));
    const boards = clipsOf(upgraded).filter((entry) => entry.type === 'leaderboard');
    expect(boards).toHaveLength(2);
    for (const entry of boards) expect(entry.clip.options).toMatchObject({ showMods: false });
  });

  it('keeps a beatmap card of 0.2.2 without the chips it did not draw, and leaves the other cards as they are', () => {
    const upgraded = upgrade(read('project-two-leaderboards.json'));
    const cards = clipsOf(upgraded).filter((entry) => entry.type === 'beatmapCard');
    expect(cards.length).toBeGreaterThan(0);
    for (const entry of cards) expect(entry.clip.options).toMatchObject({ showMods: false });
    expect(upgraded.scenes.beatmapCard).toHaveLength(1);
    expect(upgraded.scenes.beatmapCard[0].options).toMatchObject({ showMods: false });
    // The results and player cards always drew their mods: the option is read as on when it is not stored.
    for (const entry of clipsOf(upgraded).filter((e) => e.type === 'results')) {
      expect(entry.clip.options).not.toHaveProperty('showMods');
    }
    for (const kind of ['results', 'playerCard']) {
      expect(upgraded.scenes[kind][0].options).not.toHaveProperty('showMods');
    }
  });

  it('lets a file that is not shaped like a project through for the checks that follow', () => {
    for (const value of [null, 'text', 7, [], { timeline: 3 }, { timeline: { video: 'x' } }]) {
      expect(() =>
        upgradeStoredProject(value, 1, {
          styles: BUILTIN_STYLES,
          accent: CLASSIC_THEME.accent,
          auto: null,
        }),
      ).not.toThrow();
    }
    expect(
      upgradeStoredProject(null, 1, {
        styles: BUILTIN_STYLES,
        accent: CLASSIC_THEME.accent,
        auto: null,
      }),
    ).toBeNull();
  });
});

describe('the YouTube text of an older project', () => {
  it('becomes today’s default only when it is word for word an earlier default', () => {
    const title = '{player} | {artist} - {title} [{diff}] +{mods} {acc}% {pp}pp {status}';
    const upgraded = upgradedStoredYoutube({ title, description: 'Mine' }) as Json;
    expect(upgraded).toEqual({ title: DEFAULT_YOUTUBE_TEMPLATES.title, description: 'Mine' });
    // A text the user edited stays as it was written, and so does a value that is no pair of texts.
    const edited = { title: `${title} !`, description: 'Mine' };
    expect(upgradedStoredYoutube(edited)).toBe(edited);
    expect(upgradedStoredYoutube(7)).toBe(7);
  });
});

describe('upgrading a layout preset saved by 0.2.2', () => {
  const json = JSON.stringify(read('layout-preset.json'));
  const read1 = readLayoutPresetJson(json);

  it('is read as a preset of the current version, and says it was upgraded', () => {
    expect('layoutPreset' in read1 && read1.upgraded).toBe(true);
    expect('layoutPreset' in read1 && read1.layoutPreset.version).toBe(2);
  });

  it('gives each of its leaderboards the board of the first, with the options the styles gained', () => {
    const { layoutPreset } = read1 as Extract<typeof read1, { layoutPreset: unknown }>;
    const clips = layoutPreset.parts.tracks!.video.flatMap((track) =>
      'clips' in track ? track.clips : [],
    );
    const boards = clips.filter((clip) => clip.type === 'leaderboard');
    expect(boards).toHaveLength(2);
    for (const clip of boards) {
      expect(clip.options).toMatchObject({ order: 'score', boardSize: '50', modsMode: 'replay' });
    }
    expect(layoutPreset.parts.scenes!.results[0]!.options).toMatchObject({ credit: false });
    // The Broadcast bar did not write the mods, and keeps not writing them.
    const bar = clips.find((clip) => clip.type === 'mapInfo')!;
    expect(bar.options).toMatchObject({ showMods: false });
  });

  it('keeps its beatmap card without the chips it did not draw', () => {
    const { layoutPreset } = read1 as Extract<typeof read1, { layoutPreset: unknown }>;
    expect(layoutPreset.parts.scenes!.beatmapCard[0]!.options).toMatchObject({ showMods: false });
    expect(layoutPreset.parts.scenes!.results[0]!.options).not.toHaveProperty('showMods');
  });

  it('keeps no value typed for the thumbnail, which belongs to one play', () => {
    const { layoutPreset } = read1 as Extract<typeof read1, { layoutPreset: unknown }>;
    expect(layoutPreset.parts.thumb!.fields).toEqual({});
  });

  it('is not upgraded again', () => {
    const { layoutPreset } = read1 as Extract<typeof read1, { layoutPreset: unknown }>;
    const again = readLayoutPresetJson(JSON.stringify(layoutPreset));
    expect(again).toMatchObject({ upgraded: false });
    expect('layoutPreset' in again && again.layoutPreset).toEqual(layoutPreset);
  });
});

describe('an export job written by 0.2.2', () => {
  it('is refused, with what to do about it', () => {
    const parsed = parseExportJob({ ...sampleExportJob(), version: 1 });
    expect(parsed).toEqual({
      error: expect.stringMatching(/earlier version.*Make it again from the studio/),
    });
  });
});
