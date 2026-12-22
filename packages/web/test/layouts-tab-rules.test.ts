/**
 * The time line rules of a layout preset and a project in the Layouts tab: a project reads its
 * rules back against the layout preset it is made with (so a new project of a layout preset is
 * not modified, and saving back keeps what the project cannot say), the Modified box lists the
 * layout preset's value and the project's, and applying a layout preset to an open project gives
 * it the failure effect's style and the mix without moving a clip.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, checkLayoutPreset } from '@ord/core';
import type { LayoutPreset, LayoutPresetChange, LayoutPresetParts } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, layoutPresetTracksOf } from '@ord/core/edit';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  PlayFacts,
  TimelineRules,
  VideoClip,
} from '@ord/core/edit';
import {
  LayoutPresetLibrary,
  layoutPresetKey,
} from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { projectMediaParams } from '../src/studio/media/project-media-params.ts';
import {
  FACTS,
  PLAYER_DIM,
  loadProject,
  newState,
  openProject,
  projectMemory,
} from './project-fixtures.ts';

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: StoredLayoutPreset, run: (parts: string[]) => void) => void>(),
  save: vi.fn<(input: { now: LayoutPresetParts; shortened: string[] }) => Promise<unknown>>(),
}));

vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({ chooseLookToSave: asks.save }));

const SCENES = builtinSceneLooks();
/** The play of the fixtures, failed two seconds before its end. */
const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: 7000, failTime: 7000 } };
const failedOf = (facts: PlayFacts): boolean => facts.play.failTime !== null;

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const value = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(value);
  return value;
}

/** The tracks of the default look, as a layout preset saves them. */
function defaultTracks() {
  const base = loadProject('replay:0', SCENES, projectMemory());
  return layoutPresetTracksOf(base.timeline, newState(base).editContext().frameMs);
}

/** The user's layout preset `id` of `rule` and the default look's tracks. */
function stored(rule: TimelineRules | null, id = '7', name = 'Mine'): StoredLayoutPreset {
  const parts: LayoutPresetParts = { tracks: defaultTracks() };
  if (rule !== null) parts.timeline = rule;
  return { id, modifiedAt: 0, layoutPreset: newLayoutPreset(name, parts, '1.0.0', null) };
}

/** A new project of `preset` for the play `facts`, as the studio makes it. */
async function startedFrom(preset: StoredLayoutPreset, facts: PlayFacts): Promise<StudioProject> {
  const opened = await startNewProject(
    openProject('replay:new', SCENES),
    { scenes: SCENES, autoPlay: false, prefs: DEFAULT_PREFS },
    { source: async () => null, given: preset.layoutPreset },
  );
  const { project } = projectOf(opened, DEFAULT_PREFS.export.timeline, facts, PLAYER_DIM);
  // A project the studio starts from the chosen layout preset names it.
  return { ...project, layoutPresetId: layoutPresetKey(preset.id) };
}

interface Saved {
  id: string | null;
  layoutPreset: LayoutPreset;
}

/** The main process: keeps what `layoutPresets.save` is asked, and answers the other calls with nothing. */
function page(saved: Saved[]): void {
  const ord = {
    invoke: async (channel: string, request: Saved) => {
      if (channel === 'layoutPresets.save') {
        saved.push(request);
        return {
          ok: true,
          value: { id: request.id ?? 'new-1', modifiedAt: 0, layoutPreset: request.layoutPreset },
        };
      }
      if (channel === 'app.info') return { ok: true, value: { version: '1.2.3' } };
      return { ok: true, value: [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
}

/** What the tests reach of the tab besides what it shows. */
interface Tab {
  status(): { name: string | null; modified: boolean };
  nowParts(): LayoutPresetParts;
  applied(): { stored: StoredLayoutPreset; changes: LayoutPresetChange[] } | null;
  saveAsNew(): Promise<void>;
  saveTo(stored: StoredLayoutPreset): Promise<void>;
  applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
  applyDialog(stored: StoredLayoutPreset): void;
}

/** The Layouts tab over `project` (a play with `facts`) and a library of `presets`. */
function setup(
  project: StudioProject,
  presets: StoredLayoutPreset[],
  facts: PlayFacts = FACTS,
  prefs: Prefs = DEFAULT_PREFS,
) {
  const saved: Saved[] = [];
  page(saved);
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = presets;
  layoutPresets.loaded = true;
  layoutPresets.refresh = async () => {};
  const state = newState(project, facts);
  const toast = vi.fn();
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets,
    prefs: () => prefs,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  }) as unknown as Tab;
  return { tab, saved, state, layoutPresets, toast };
}

beforeEach(() => {
  asks.save.mockReset();
  asks.apply.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** Rules that differ from the program's wherever a project of some play cannot say them. */
const RULES: Readonly<Record<string, TimelineRules>> = {
  'the player card off': rules((r) => (r.intro.playerCard = { enabled: false, duration: 7000 })),
  'a freeze failure of two seconds': rules((r) => {
    r.failure = { style: 'freeze', effectMs: 2000, out: { kind: 'dipToBlack', durationMs: 800 } };
  }),
  'no music under the results': rules((r) => (r.outro.music = 'none')),
  'the song going on under the results': rules((r) => (r.outro.music = 'continue')),
  'both intro cards off, the song preview and its own intro transitions': rules((r) => {
    r.intro.playerCard.enabled = false;
    r.intro.beatmapCard.enabled = false;
    r.intro.music = 'preview';
    r.transitions.intro = {
      in: { kind: 'crossDissolve', durationMs: 900 },
      out: { kind: 'dipToBlack', durationMs: 1200 },
    };
  }),
  'every card off': rules((r) => {
    r.intro.playerCard = { enabled: false, duration: 2000 };
    r.intro.beatmapCard = { enabled: false, duration: 4000 };
    r.outro.results = { enabled: false, duration: 12_000 };
    r.transitions.results = { in: null, out: null };
  }),
};

describe('a new project of a layout preset', () => {
  for (const [name, rule] of Object.entries(RULES)) {
    for (const facts of [FACTS, FAILED]) {
      const outcome = failedOf(facts) ? 'failed' : 'passed';
      it(`reads back the layout preset’s rules and is not modified: ${name}, a play that ${outcome}`, async () => {
        const mine = stored(rule);
        const { tab } = setup(await startedFrom(mine, facts), [mine], facts);
        expect(tab.nowParts().timeline).toEqual(rule);
        expect(tab.applied()!.changes).toEqual([]);
        expect(tab.status()).toEqual({ name: 'Mine', modified: false });
      });
    }
  }

  it('saved back after an element was moved keeps the rules the layout preset had', async () => {
    const rule = rules((r) => {
      r.intro.playerCard = { enabled: false, duration: 7000 };
      r.failure = { style: 'freeze', effectMs: 2000, out: null };
    });
    const mine = stored(rule);
    const { tab, saved, state } = setup(await startedFrom(mine, FACTS), [mine]);
    const timeline = structuredClone(state.project.timeline);
    const moved = timeline.video
      .flatMap((track) => track.clips)
      .find(
        (clip): clip is ElementClip => clip.kind === 'element' && clip.transform.rect !== null,
      )!;
    moved.transform.rect = { ...moved.transform.rect!, x: moved.transform.rect!.x + 40 };
    state.commit({ timeline }, 'Move');
    expect(tab.applied()!.changes.map((change) => change.label)).toEqual(['Elements & tracks']);
    await tab.saveTo(mine);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.layoutPreset.parts.timeline).toEqual(rule);
    // What was moved is what was saved.
    expect(saved[0]!.layoutPreset.parts.tracks).not.toEqual(mine.layoutPreset.parts.tracks);
  });
});

describe('a card longer than a layout preset can keep', () => {
  const lengthen = (state: StudioState, clip: string, by: number) => {
    const { start } = state.project.timeline.video
      .flatMap((track) => track.clips)
      .find((entry) => entry.id === clip)!;
    const to = start + by;
    expect(state.edit({ op: 'trim', clips: [clip], edge: 'end', to, alone: false }).ok).toBe(true);
  };

  it('is saved at 60 s and told of, and the project keeps its length', async () => {
    const mine = stored(rules());
    const { tab, saved, state, layoutPresets, toast } = setup(await startedFrom(mine, FACTS), [
      mine,
    ]);
    lengthen(state, 'results', 61_000);
    const before = state.project.timeline;
    await tab.saveTo(mine);
    expect(checkLayoutPreset(saved[0]!.layoutPreset)).toBeNull();
    expect(saved[0]!.layoutPreset.parts.timeline!.outro.results).toEqual({
      enabled: true,
      duration: 60_000,
    });
    expect(toast.mock.calls).toEqual([
      ['Saved to Mine. A layout preset keeps a card for at most 60 s: Results.', 'success'],
    ]);
    expect(state.project.timeline).toBe(before);
    layoutPresets.layoutPresets = [{ ...mine, layoutPreset: saved[0]!.layoutPreset }];
    expect(tab.status()).toEqual({ name: 'Mine', modified: false });
  });

  it('is named to the dialog that asks for the name', async () => {
    const { tab, state } = setup(await startedFrom(stored(rules()), FACTS), []);
    lengthen(state, 'results', 61_000);
    asks.save.mockResolvedValue(null);
    await tab.saveAsNew();
    expect(asks.save.mock.calls[0]![0].shortened).toEqual(['results']);
  });

  it('is not told of at exactly 60 s, nor when the layout preset has no such part', async () => {
    const mine = stored(rules());
    const { tab, saved, state, toast } = setup(await startedFrom(mine, FACTS), [mine]);
    lengthen(state, 'results', 60_000);
    await tab.saveTo(mine);
    expect(saved[0]!.layoutPreset.parts.timeline!.outro.results.duration).toBe(60_000);
    lengthen(state, 'results', 61_000);
    await tab.saveTo(stored(null));
    expect(toast.mock.calls).toEqual([
      ['Saved to Mine', 'success'],
      ['Saved to Mine', 'success'],
    ]);
  });
});

describe('a card the project does not have', () => {
  it('is saved as off, as long as the layout preset had it, when it was deleted', async () => {
    const rule = rules((r) => (r.outro.results.duration = 11_000));
    const mine = stored(rule);
    const { tab, saved, state } = setup(await startedFrom(mine, FACTS), [mine]);
    expect(state.edit({ op: 'delete', clips: ['results'], alone: false }).ok).toBe(true);
    expect(
      tab.applied()!.changes.map(({ label, from, to }) => `${label}: ${from} → ${to}`),
    ).toEqual(['Results: 11 s → off']);
    await tab.saveTo(mine);
    expect(saved[0]!.layoutPreset.parts.timeline!.outro.results).toEqual({
      enabled: false,
      duration: 11_000,
    });
    // Nothing else of the rules changed with it.
    expect(saved[0]!.layoutPreset.parts.timeline).toEqual(
      rules((r) => (r.outro.results = { enabled: false, duration: 11_000 })),
    );
  });

  it('is put back from the project’s media as long as the layout preset has it, and is then saved as on', async () => {
    const rule = rules((r) => (r.intro.playerCard = { enabled: false, duration: 7000 }));
    const mine = stored(rule);
    const { tab, saved, state, layoutPresets } = setup(await startedFrom(mine, FACTS), [mine]);
    const cards = () =>
      state.project.timeline.video
        .flatMap((track) => track.clips)
        .filter((clip) => clip.kind === 'scene' && clip.scene === 'playerCard');
    expect(cards()).toEqual([]);
    const params = projectMediaParams(state, DEFAULT_PREFS, layoutPresets);
    expect(params.rules.intro.playerCard).toEqual({ enabled: false, duration: 7000 });
    const end = Math.max(
      ...state.project.timeline.video.flatMap((track) =>
        track.clips.map((clip) => clip.start + ('duration' in clip ? clip.duration : 0)),
      ),
    );
    const placed = state.edit({
      op: 'placeMedia',
      item: { kind: 'project', item: 'playerCard' },
      at: end + 1000,
      track: null,
      params,
    });
    expect(placed.ok).toBe(true);
    expect(cards()).toMatchObject([{ duration: 7000, disabled: false }]);
    await tab.saveTo(mine);
    expect(saved[0]!.layoutPreset.parts.timeline!.intro.playerCard).toEqual({
      enabled: true,
      duration: 7000,
    });
  });

  it('is as long as the settings’ rules say when the project’s layout preset keeps no rules', async () => {
    const mine = stored(null);
    const base = await startedFrom(
      stored(rules((r) => (r.intro.playerCard.enabled = false))),
      FACTS,
    );
    const { state, layoutPresets } = setup(base, [mine]);
    const params = projectMediaParams(state, DEFAULT_PREFS, layoutPresets);
    expect(params.rules.intro.playerCard).toEqual({
      enabled: false,
      duration: DEFAULT_TIMELINE_RULES.intro.playerCard.duration,
    });
  });
});

describe('saving the look as a new layout preset', () => {
  /** The parts the save dialog is given for the look as it is. */
  async function offered(tab: Tab): Promise<LayoutPresetParts> {
    let now: LayoutPresetParts | null = null;
    asks.save.mockImplementation(async (input) => {
      now = input.now;
      return null;
    });
    await tab.saveAsNew();
    return now!;
  }
  /** What a project of a play that passed cannot say: no intro card, no failure effect. */
  const rule = rules((r) => {
    r.intro.playerCard = { enabled: false, duration: 7000 };
    r.intro.beatmapCard = { enabled: false, duration: 4000 };
    r.intro.music = 'preview';
    r.failure = { style: 'freeze', effectMs: 2000, out: null };
  });
  /** Settings whose two rows for new projects are not the program's. */
  const prefs: Prefs = {
    ...DEFAULT_PREFS,
    export: {
      ...DEFAULT_PREFS.export,
      timeline: rules((r) => {
        r.intro.music = 'preview';
        r.mix.master.normalize = false;
      }),
    },
  };

  it('takes what the project cannot say from the layout preset the project is made with', async () => {
    const mine = stored(rule);
    const { tab } = setup(await startedFrom(mine, FACTS), [mine]);
    expect((await offered(tab)).timeline).toEqual(rule);
  });

  it('takes it from the settings’ rules when that layout preset is gone', async () => {
    const mine = stored(rule);
    const { tab } = setup(await startedFrom(mine, FACTS), [], FACTS, prefs);
    const now = (await offered(tab)).timeline!;
    expect(now.intro).toEqual({
      playerCard: { enabled: false, duration: DEFAULT_TIMELINE_RULES.intro.playerCard.duration },
      beatmapCard: { enabled: false, duration: DEFAULT_TIMELINE_RULES.intro.beatmapCard.duration },
      music: 'preview',
    });
    expect(now.failure).toEqual(DEFAULT_TIMELINE_RULES.failure);
    // What the project can say is the project's: its master bus, not the settings' switch.
    expect(now.mix.master.normalize).toBe(true);
  });

  it('takes it from the settings’ rules when that layout preset keeps no rules', async () => {
    const project = await startedFrom(stored(rule), FACTS);
    const { tab } = setup(project, [stored(null)], FACTS, prefs);
    const now = (await offered(tab)).timeline!;
    expect(now.intro.music).toBe('preview');
    expect(now.intro.playerCard).toEqual({
      enabled: false,
      duration: DEFAULT_TIMELINE_RULES.intro.playerCard.duration,
    });
    expect(now.failure).toEqual(DEFAULT_TIMELINE_RULES.failure);
  });
});

describe('the Modified box', () => {
  it('lists a rule as the layout preset’s value, then the project’s', async () => {
    const rule = rules((r) => (r.intro.playerCard = { enabled: false, duration: 7000 }));
    const mine = stored(rule);
    const { tab, state } = setup(await startedFrom(mine, FACTS), [mine]);
    const results = state.project.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.id === 'results')!;
    const trimmed = state.edit({
      op: 'trim',
      clips: ['results'],
      edge: 'end',
      to: results.start + 12_000,
      alone: false,
    });
    expect(trimmed.ok).toBe(true);
    const { changes } = tab.applied()!;
    // The box writes each as `<label>: <from> → <to>`: here "Results: 9 s → 12 s".
    expect(changes).toEqual([{ part: 'timeline', label: 'Results', from: '9 s', to: '12 s' }]);
  });

  it('tells a card’s transition and the failure effect’s end changed', async () => {
    const mine = stored(rules());
    const { tab, state } = setup(await startedFrom(mine, FAILED), [mine], FAILED);
    const transitions = state.project.timeline.video.flatMap((track) => track.transitions);
    const at = (clip: string, edge: 'start' | 'end') =>
      transitions.find((t) => t.at.edge === edge && t.at.clip === clip)!.id;
    state.edit({
      op: 'setTransition',
      transition: at('results', 'end'),
      patch: { durationMs: 2000 },
    });
    state.edit({ op: 'removeTransition', transition: at('fail', 'end') });
    expect(tab.applied()!.changes.map(({ label, to }) => `${label}: ${to}`)).toEqual([
      'Failure timing: changed',
      'Card transitions: changed',
    ]);
  });
});

describe('switching an intro card off or taking it away', () => {
  const dips = rules((r) => {
    r.intro.beatmapCard.duration = 5000;
    r.transitions.intro = {
      in: { kind: 'dipToBlack', durationMs: 700 },
      out: { kind: 'dipToBlack', durationMs: 800 },
    };
  });

  it('lists the card and no change of the card transitions when it is only disabled', async () => {
    const mine = stored(dips);
    const { tab, state } = setup(await startedFrom(mine, FACTS), [mine]);
    const off = state.edit({
      op: 'setEnabled',
      clips: ['beatmap-card'],
      enabled: false,
      alone: false,
    });
    expect(off.ok).toBe(true);
    const { changes } = tab.applied()!;
    expect(changes.map(({ label, from, to }) => `${label}: ${from} → ${to}`)).toEqual([
      'Beatmap card: 5 s → off',
    ]);
    // Saved back, the preset keeps its 800 ms dip.
    expect(tab.nowParts().timeline!.transitions.intro).toEqual(dips.transitions.intro);
  });

  it('falls back to the layout preset’s transitions when no intro card is left', async () => {
    const mine = stored(dips);
    const { tab, state } = setup(await startedFrom(mine, FACTS), [mine]);
    const gone = state.edit({
      op: 'delete',
      clips: ['beatmap-card', 'player-card'],
      alone: false,
    });
    expect(gone.ok).toBe(true);
    expect(tab.nowParts().timeline!.transitions.intro).toEqual(dips.transitions.intro);
  });
});

/** Where every clip is, how long, from where in its source, and whether it is on. */
function places(timeline: EditTimeline): unknown[] {
  return [...timeline.video, ...timeline.audio].map((track) => [
    track.id,
    (track.clips as (VideoClip | AudioClip)[]).map((clip) => ({
      id: clip.id,
      start: clip.start,
      disabled: clip.disabled,
      duration: 'duration' in clip ? clip.duration : null,
      inPoint: 'inPoint' in clip ? clip.inPoint : null,
      outPoint: 'outPoint' in clip ? clip.outPoint : null,
    })),
  ]);
}

/** Every transition of the time line, by track: where, which kind, how long. */
function transitionsOf(timeline: EditTimeline): unknown[] {
  return timeline.video.map((track) => [
    track.id,
    track.transitions.map((t) => [t.at, t.kind, t.durationMs]),
  ]);
}

/** The fades of the cards' songs. */
function songFades(timeline: EditTimeline): unknown[] {
  return timeline.audio
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'song')
    .map((clip) => [clip.id, clip.fadeInMs, clip.fadeOutMs]);
}

describe('a layout preset with rules applied to an open project', () => {
  /** Rules far from those the project was laid out by. */
  const other = rules((r) => {
    r.intro.playerCard = { enabled: false, duration: 2000 };
    r.intro.beatmapCard = { enabled: true, duration: 8000 };
    r.outro.results = { enabled: true, duration: 12_000 };
    r.intro.music = 'none';
    r.outro.music = 'none';
    r.failure = { style: 'freeze', effectMs: 2500, out: null };
    r.transitions.intro = { in: null, out: { kind: 'dipToBlack', durationMs: 640 } };
    r.transitions.results = { in: null, out: { kind: 'crossDissolve', durationMs: 300 } };
    r.mix.gameplay = { volumeDb: -3, stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 } };
    r.mix.cardMusic.volumeDb = -9;
    r.mix.master = { volumeDb: -1, normalize: false, targetLufs: -16 };
  });
  /** The layout preset the project is made with: music under every card. */
  const own = rules((r) => (r.intro.music = 'preview'));

  /** The ways a layout preset reaches an open project whole: its row, Revert, and Apply… with every part. */
  const WAYS: Readonly<Record<string, (tab: Tab, preset: StoredLayoutPreset) => Promise<void>>> = {
    'a click on its row (and Revert)': (tab, preset) => tab.applyLayoutPreset(preset),
    'Apply… with every part': async (tab, preset) => {
      asks.apply.mockImplementation((entry, run) => run(Object.keys(entry.layoutPreset.parts)));
      tab.applyDialog(preset);
      // The dialog's choice is applied once the skins were read: the test waits for the project.
      await vi.waitFor(() => expect(asks.apply).toHaveBeenCalled());
    },
  };

  for (const [way, apply] of Object.entries(WAYS)) {
    for (const facts of [FACTS, FAILED]) {
      const outcome = failedOf(facts) ? 'failed' : 'passed';
      it(`leaves every clip, transition and song fade as it was, by ${way}, a play that ${outcome}`, async () => {
        const mine = stored(own, '1', 'Own');
        const preset = stored(other, '2', 'Other');
        const { tab, state } = setup(await startedFrom(mine, facts), [mine, preset], facts);
        const before = state.project.timeline;
        expect(songFades(before).length).toBeGreaterThan(0);
        await apply(tab, preset);
        await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:2'));
        const after = state.project.timeline;
        expect(places(after)).toEqual(places(before));
        expect(transitionsOf(after)).toEqual(transitionsOf(before));
        expect(songFades(after)).toEqual(songFades(before));
        expect(after.links).toEqual(before.links);
        // The results card is still as long as the user had it, not the 12 s of the rules.
        expect(after.video.flatMap((t) => t.clips).find((c) => c.id === 'results')).toMatchObject({
          duration: 9000,
        });
      });
    }
  }

  it('gives the failure effect the style, and the tracks, game sound clips and master the mix', async () => {
    const mine = stored(own, '1', 'Own');
    const preset = stored(other, '2', 'Other');
    const { tab, state } = setup(await startedFrom(mine, FAILED), [mine, preset], FAILED);
    await tab.applyLayoutPreset(preset);
    const { timeline } = state.project;
    const fail = timeline.video.flatMap((track) => track.clips).filter((c) => c.kind === 'fail');
    expect(fail.map((clip) => [clip.style, clip.duration])).toEqual([['freeze', 1500]]);
    const fader = (id: string) => timeline.audio.find((track) => track.id === id)!.volumeDb;
    expect(fader('gameplay-audio')).toBe(-3);
    expect(fader('card-music')).toBe(-9);
    const sounds = timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(sounds).toHaveLength(2);
    for (const clip of sounds) expect(clip.stems).toEqual(other.mix.gameplay.stems);
    expect(timeline.master).toEqual(other.mix.master);
    // What it did not take stays listed: the cards, their transitions and music are the project's.
    expect(tab.applied()!.changes.map((change) => change.label)).toEqual([
      'Player card',
      'Beatmap card',
      'Results',
      'Intro music',
      'Failure timing',
      'Card transitions',
    ]);
  });

  it('gets the mix and the failure style back on Revert, and not the length of a card', async () => {
    const mine = stored(own);
    const { tab, state } = setup(await startedFrom(mine, FAILED), [mine], FAILED);
    const results = state.project.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.id === 'results')!;
    state.edit({
      op: 'trim',
      clips: ['results'],
      edge: 'end',
      to: results.start + 12_000,
      alone: false,
    });
    state.edit({ op: 'setMaster', patch: { normalize: false } });
    state.edit({ op: 'setClip', clip: 'fail', patch: { style: 'freeze' }, alone: false });
    expect(tab.applied()!.changes.map((change) => change.label)).toEqual([
      'Results',
      'Failure screen',
      'Normalise loudness',
    ]);
    const before = places(state.project.timeline);
    // Revert applies the project's layout preset again.
    await tab.applyLayoutPreset(mine);
    expect(places(state.project.timeline)).toEqual(before);
    expect(
      tab.applied()!.changes.map(({ label, from, to }) => `${label}: ${from} → ${to}`),
    ).toEqual(['Results: 9 s → 12 s']);
  });

  it('keeps the fade the user gave the playfield and the game sound when it has tracks', async () => {
    const mine = stored(own, '1', 'Own');
    const preset = stored(other, '2', 'Other');
    const { tab, state } = setup(await startedFrom(mine, FACTS), [mine, preset]);
    const timeline = structuredClone(state.project.timeline);
    const playfield = timeline.video.find((track) => track.id === 'playfield')!;
    playfield.transitions.find((t) => t.at.edge === 'start')!.durationMs = 1234;
    const sound = timeline.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    sound.fadeInMs = 77;
    // A track the layout preset has is not in the project: applying adds it.
    timeline.video = timeline.video.filter((track) => track.id !== 'pp');
    state.commit({ timeline }, 'Edit');
    await tab.applyLayoutPreset(preset);
    const after = state.project.timeline;
    const fades = (id: string) =>
      after.video
        .find((track) => track.id === id)!
        .transitions.map((t) => [t.at.edge, t.kind, t.durationMs]);
    expect(fades('playfield')).toEqual([
      ['start', 'crossDissolve', 1234],
      ['end', 'crossDissolve', 500],
    ]);
    expect(
      after.audio.flatMap((track) => track.clips).find((clip) => clip.kind === 'gameplayAudio'),
    ).toMatchObject({ fadeInMs: 77 });
    expect(after.video.some((track) => track.id === 'pp')).toBe(true);
  });

  it('fades the clips it adds by the transitions the project’s cards have now', async () => {
    const mine = stored(own, '1', 'Own');
    const preset = stored(other, '2', 'Other');
    const { tab, state } = setup(await startedFrom(mine, FACTS), [mine, preset]);
    const cards = state.project.timeline.video.find((track) => track.id === 'cards')!;
    const out = cards.transitions.find((t) => t.at.edge === 'end' && t.at.clip === 'beatmap-card')!;
    state.edit({ op: 'setTransition', transition: out.id, patch: { durationMs: 900 } });
    const timeline = structuredClone(state.project.timeline);
    timeline.video = timeline.video.filter((track) => track.id !== 'pp');
    state.commit({ timeline }, 'Remove pp');
    await tab.applyLayoutPreset(preset);
    const fades = (id: string) =>
      state.project.timeline.video
        .find((track) => track.id === id)!
        .transitions.map((t) => [t.at.edge, t.kind, t.durationMs]);
    // The project's cards: 900 ms out of the intro, 500 ms into the results; not the rules' 640.
    expect(fades('pp')).toEqual([
      ['start', 'crossDissolve', 900],
      ['end', 'crossDissolve', 500],
    ]);
    // A track that was there keeps the fades it had.
    expect(fades('skin-combo')).toEqual([
      ['start', 'crossDissolve', 500],
      ['end', 'crossDissolve', 500],
    ]);
  });
});
