/**
 * The rules a time line comes to (`timelineRulesOf`): what the time line can say is the time
 * line's, what it cannot say (a card that is off, the failure effect of a play that passed, the
 * results music of a play that failed) is the base's, so that a time line laid out by some rules
 * reads back as those rules whatever the play.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { timelineRulesOf, withCardsWithinRules } from '../src/edit/apply-rules.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { checkTimelineRules, DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { facts, FACTS, song } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

const FAILED = facts({ end: 31_000, failTime: 31_000 });

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(LONG_INTRO_RULES) as TimelineRules;
  change(value);
  return value;
}

function build(rule: TimelineRules, play: PlayFacts = FACTS): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: rule,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: play,
  });
}

/** The rules a new time line of `rule` for `play` reads back, with `rule` as what it cannot say. */
function readBack(rule: TimelineRules, play: PlayFacts = FACTS): TimelineRules {
  return timelineRulesOf(build(rule, play), rule, play.play.failTime !== null);
}

function edited(timeline: EditTimeline, edit: TimelineEdit, play: PlayFacts = FACTS): EditTimeline {
  const result = applyEdit(timeline, edit, { ...CTX, facts: play });
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.timeline;
}

describe('the rules a new time line reads back', () => {
  it('keep a card that is off as off, with the length the rules have for it', () => {
    const saved = rules((r) => (r.intro.playerCard = { enabled: false, duration: 7000 }));
    expect(readBack(saved).intro.playerCard).toEqual({ enabled: false, duration: 7000 });
    // Against other rules, the card that is not there is still off, with their length.
    expect(timelineRulesOf(build(saved), rules(), false).intro.playerCard).toEqual({
      enabled: false,
      duration: 5000,
    });
  });

  it('keep the failure effect of the rules for a play that passed', () => {
    const saved = rules((r) => {
      r.failure = {
        style: 'freeze',
        effectMs: 2000,
        out: { kind: 'dipToBlack', durationMs: 800 },
      };
    });
    expect(readBack(saved).failure).toEqual(saved.failure);
  });

  it('keep the results music of the rules for a play that failed', () => {
    const saved = rules((r) => (r.outro.music = 'continue'));
    expect(readBack(saved, FAILED).outro.music).toBe('continue');
    // A play that failed has no song under the results, whatever the rules say.
    const none = rules((r) => (r.outro.music = 'none'));
    expect(readBack(none, FAILED).outro.music).toBe('none');
  });

  it('keep the intro’s music and transitions of the rules when both intro cards are off', () => {
    const saved = rules((r) => {
      r.intro.playerCard.enabled = false;
      r.intro.beatmapCard.enabled = false;
      r.intro.music = 'preview';
      r.transitions.intro = {
        in: { kind: 'crossDissolve', durationMs: 900 },
        out: { kind: 'dipToBlack', durationMs: 1200 },
      };
    });
    const read = readBack(saved);
    expect(read.intro.music).toBe('preview');
    expect(read.transitions.intro).toEqual(saved.transitions.intro);
  });

  it('are the rules it was laid out by, for every choice of cards, music and outcome', () => {
    let cases = 0;
    for (const playerCard of [true, false]) {
      for (const beatmapCard of [true, false]) {
        for (const results of [true, false]) {
          for (const introMusic of ['preview', 'none'] as const) {
            for (const outroMusic of ['continue', 'none'] as const) {
              for (const play of [FACTS, FAILED]) {
                const saved = rules((r) => {
                  r.intro.playerCard.enabled = playerCard;
                  r.intro.beatmapCard.enabled = beatmapCard;
                  r.outro.results.enabled = results;
                  r.intro.music = introMusic;
                  r.outro.music = outroMusic;
                });
                const failed = play.play.failTime !== null;
                expect(
                  readBack(saved, play),
                  JSON.stringify({
                    playerCard,
                    beatmapCard,
                    results,
                    introMusic,
                    outroMusic,
                    failed,
                  }),
                ).toEqual(saved);
                cases++;
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(64);
  });

  it('are the rules it was laid out by when they are far from the defaults', () => {
    const saved = rules((r) => {
      r.intro.playerCard = { enabled: false, duration: 3000 };
      r.intro.beatmapCard = { enabled: true, duration: 4000 };
      r.outro.results = { enabled: true, duration: 12_000 };
      r.intro.music = 'preview';
      r.failure = { style: 'freeze', effectMs: 2500, out: null };
      r.transitions.intro = { in: null, out: { kind: 'dipToBlack', durationMs: 700 } };
      r.transitions.results = { in: { kind: 'dipToBlack', durationMs: 300 }, out: null };
      r.mix.gameplay = {
        volumeDb: -3,
        stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 },
      };
      r.mix.cardMusic.volumeDb = -9;
      r.mix.master = { volumeDb: -1, normalize: false, targetLufs: -16 };
    });
    expect(readBack(saved)).toEqual(saved);
    expect(readBack(saved, FAILED)).toEqual(saved);
  });
});

describe('the rules a time line reads back after an edit', () => {
  it('have a deleted card as off, with the length the base has for it', () => {
    const saved = rules((r) => (r.outro.results.duration = 11_000));
    const without = edited(build(saved), { op: 'delete', clips: ['results'], alone: false });
    expect(timelineRulesOf(without, saved, false).outro.results).toEqual({
      enabled: false,
      duration: 11_000,
    });
  });

  it('have a disabled card as off, with the length the base has for it', () => {
    const built = build(rules());
    const off = edited(built, {
      op: 'setEnabled',
      clips: ['player-card'],
      enabled: false,
      alone: false,
    });
    const base = rules((r) => (r.intro.playerCard.duration = 8000));
    expect(timelineRulesOf(off, base, false).intro.playerCard).toEqual({
      enabled: false,
      duration: 8000,
    });
    // A card that is off keeps the transitions it has: they are still read.
    expect(timelineRulesOf(off, base, false).transitions.intro).toEqual(
      DEFAULT_TIMELINE_RULES.transitions.intro,
    );
  });

  describe('the intro’s transitions', () => {
    const dips = rules((r) => {
      r.transitions.intro = {
        in: { kind: 'dipToBlack', durationMs: 700 },
        out: { kind: 'dipToBlack', durationMs: 800 },
      };
    });

    it('stay the preset’s when an intro card is switched off, either of them', () => {
      const built = build(dips);
      expect(timelineRulesOf(built, dips, false).transitions.intro).toEqual(dips.transitions.intro);
      for (const card of ['beatmap-card', 'player-card']) {
        const off = edited(built, {
          op: 'setEnabled',
          clips: [card],
          enabled: false,
          alone: false,
        });
        const read = timelineRulesOf(off, dips, false);
        expect(read.transitions.intro, card).toEqual(dips.transitions.intro);
        // Nothing of the transitions differs from the preset, so nothing is listed for them.
        expect(read.transitions, card).toEqual(dips.transitions);
      }
    });

    it('are the base’s when no intro card is left, and are read from the card there is when one is deleted', () => {
      const built = build(dips);
      const one = edited(built, { op: 'delete', clips: ['beatmap-card'], alone: false });
      // The player card's end has no transition: that is what the time line says.
      expect(timelineRulesOf(one, dips, false).transitions.intro).toEqual({
        in: dips.transitions.intro.in,
        out: null,
      });
      const none = edited(one, { op: 'delete', clips: ['player-card'], alone: false });
      const other = rules((r) => {
        r.transitions.intro = { in: null, out: { kind: 'crossDissolve', durationMs: 450 } };
      });
      expect(timelineRulesOf(none, other, false).transitions.intro).toEqual(
        other.transitions.intro,
      );
    });
  });

  it('have the length of a card that is on, and of the earliest of its kind', () => {
    const built = build(rules());
    const longer = edited(built, {
      op: 'trim',
      clips: ['results'],
      edge: 'end',
      to: built.video.find((t) => t.id === 'cards')!.clips.at(-1)!.start + 12_000,
      alone: false,
    });
    expect(timelineRulesOf(longer, rules(), false).outro.results).toEqual({
      enabled: true,
      duration: 12_000,
    });
  });

  it('have a card put back from the project’s media as on, as long as the base says', () => {
    const saved = rules((r) => (r.intro.playerCard = { enabled: false, duration: 7000 }));
    const built = build(saved);
    const read = timelineRulesOf(built, saved, false);
    const end = Math.max(
      ...built.video.flatMap((t) =>
        t.clips.map((c) => c.start + ('duration' in c ? c.duration : 0)),
      ),
    );
    const back = edited(built, {
      op: 'placeMedia',
      item: { kind: 'project', item: 'playerCard' },
      at: end + 1000,
      track: null,
      params: {
        rules: read,
        cards: builtinSceneChoices(),
        gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
      },
    });
    const card = back.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'scene' && clip.scene === 'playerCard')!;
    expect(card).toMatchObject({ duration: 7000, disabled: false });
    expect(timelineRulesOf(back, saved, false).intro.playerCard).toEqual({
      enabled: true,
      duration: 7000,
    });
  });
});

describe('the music of the cards, read back', () => {
  /** `timeline` with a song clip on a sound track of its own, linked to nothing. */
  function withSong(timeline: EditTimeline, start: number, duration: number): EditTimeline {
    const copy = structuredClone(timeline);
    copy.audio.push({
      id: 'my-music',
      kind: 'audio',
      name: 'Music',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      clips: [song('my-song', start, 0, duration)],
    });
    return copy;
  }

  it('is the song preview when an enabled song clip plays under the intro cards, linked or not', () => {
    const built = build(rules());
    expect(timelineRulesOf(built, rules(), false).intro.music).toBe('none');
    const under = withSong(built, 2000, 3000);
    expect(under.links.some((link) => link.clips.includes('my-song'))).toBe(false);
    // The base's own value is not what decides: the time line says it.
    expect(timelineRulesOf(under, rules(), false).intro.music).toBe('preview');
    const off = edited(under, {
      op: 'setEnabled',
      clips: ['my-song'],
      enabled: false,
      alone: true,
    });
    const preview = rules((r) => (r.intro.music = 'preview'));
    expect(timelineRulesOf(off, preview, false).intro.music).toBe('none');
    const gone = edited(under, { op: 'delete', clips: ['my-song'], alone: true });
    expect(timelineRulesOf(gone, preview, false).intro.music).toBe('none');
  });

  it('is none when the only song starts where the intro cards end', () => {
    const built = build(rules());
    const after = withSong(built, 10_000, 3000);
    expect(timelineRulesOf(after, rules(), false).intro.music).toBe('none');
  });

  it('is the results’ when an enabled song clip plays under the results card of a play that passed', () => {
    const built = build(rules((r) => (r.outro.music = 'none')));
    const results = built.video.flatMap((t) => t.clips).find((clip) => clip.id === 'results')!;
    expect(timelineRulesOf(built, rules(), false).outro.music).toBe('none');
    const under = withSong(built, results.start + 1000, 2000);
    const none = rules((r) => (r.outro.music = 'none'));
    expect(timelineRulesOf(under, none, false).outro.music).toBe('continue');
    // The intro's music is not the results': the song is not under the intro cards.
    expect(timelineRulesOf(under, none, false).intro.music).toBe('none');
  });

  it('is the base’s under the results of a play that failed, song or not', () => {
    const built = build(rules(), FAILED);
    const results = built.video.flatMap((t) => t.clips).find((clip) => clip.id === 'results')!;
    const under = withSong(built, results.start, 2000);
    const none = rules((r) => (r.outro.music = 'none'));
    expect(timelineRulesOf(under, none, true).outro.music).toBe('none');
    expect(timelineRulesOf(under, rules(), true).outro.music).toBe('continue');
  });
});

describe('the failure effect and the mix, read back', () => {
  it('are the failure clip’s style, length and end transition when there is one', () => {
    const built = build(rules(), FAILED);
    const base = rules((r) => {
      r.failure = { style: 'freeze', effectMs: 2000, out: null };
    });
    expect(timelineRulesOf(built, base, true).failure).toEqual(DEFAULT_TIMELINE_RULES.failure);
    const without = edited(built, { op: 'delete', clips: ['fail'], alone: false }, FAILED);
    expect(timelineRulesOf(without, base, true).failure).toEqual(base.failure);
  });

  it('keep the base’s fader for a structure track the time line lacks', () => {
    const built = build(rules());
    built.audio = built.audio.filter((track) => track.id !== 'card-music');
    const base = rules((r) => (r.mix.cardMusic.volumeDb = -7));
    expect(timelineRulesOf(built, base, false).mix.cardMusic.volumeDb).toBe(-7);
  });
});

describe('the rules with no card longer than rules keep', () => {
  it('have each card that is longer at 60 s, and name those', () => {
    const long = rules((r) => {
      r.intro.playerCard.duration = 61_000;
      r.intro.beatmapCard.duration = 60_000;
      r.outro.results.duration = 3_600_000;
    });
    const before = structuredClone(long);
    const { rules: within, shortened } = withCardsWithinRules(long);
    expect(shortened).toEqual(['playerCard', 'results']);
    expect(within).toEqual(
      rules((r) => {
        r.intro.playerCard.duration = 60_000;
        r.intro.beatmapCard.duration = 60_000;
        r.outro.results.duration = 60_000;
      }),
    );
    expect(firstProblem(() => checkTimelineRules(within, 'timeline'))).toBeNull();
    expect(long).toEqual(before);
  });

  it('are as they were when none is', () => {
    expect(withCardsWithinRules(rules())).toEqual({ rules: rules(), shortened: [] });
  });
});
