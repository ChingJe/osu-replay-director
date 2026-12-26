// End-to-end check that every clip keeps its own settings, in the running studio, one launch.
//
// A project is opened that has, for each kind of clip, a pair: A and B, the two halves of one clip.
// Two things are checked that only the running application proves:
//  - what the preview draws of B does not change when every setting of A is edited (the first
//    sample of each property of the catalogue, through the studio's edit, so one step of its
//    history each), for the settings that are not in the known-violation list. A change of B itself
//    must change the picture, which shows the pair is seen and the check means something;
//  - every control of the inspector is in a row that names the setting it changes (`data-prop`),
//    that is in the catalogue (or is a project edit), and every setting a clip has a row for it.
import { BUILTIN_STYLES, isBoardDataKey, readsBoard } from '@ord/core';
import { PROJECT_EDITS, PROPERTY_OWNERS, applyEdit, clipProperties } from '@ord/core/edit';
import type {
  AnyClip,
  AudioSchedule,
  EditTimeline,
  PlayFacts,
  PropertyOwner,
  TimelineEdit,
} from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KNOWN_VIOLATIONS } from '../packages/web/test/clip-independence.known.ts';
import {
  FRAME_MS,
  clipsOf,
  contextFor,
  durationOf,
  pairOf,
  run,
} from '../packages/web/test/clip-independence-pairs.ts';
import { solidPng } from '../test-support/images.ts';
import { toneWav } from '../test-support/sounds.ts';
import { waitForInspector } from './inspector.ts';
import { previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { clickClip } from './studio-elements.ts';
import {
  FOLD as THEME_FOLD,
  setOutlineOpen,
  setShadowOpen,
  setThemeOpen,
} from './theme-section.ts';

/** A project of the studio has one play, and a comparison is of two: the unit test covers it. */
const OWNERS = PROPERTY_OWNERS.filter((owner) => owner !== 'element:comparison');

let app: PreviewApp;
let page: Page;

/** The kinds of clips that are heard and not seen: the preview's picture says nothing of them. */
const SOUND_OWNERS: ReadonlySet<PropertyOwner> = new Set([
  'gameplayAudio',
  'song',
  'media',
  'storyboardAudio',
]);

/** The play's facts as the saved time line says them (the synthetic map is 40 s long). */
function factsOf(timeline: EditTimeline): PlayFacts {
  const play = timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((clip) => clip.kind === 'playfield')!;
  if (play.kind !== 'playfield') throw new Error('The project has no playfield clip');
  return {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: null,
      clockRate: timeline.clockRate,
    },
    previewTime: -1,
    songLength: 46_000,
    appears: {},
  };
}

/** The pair of each kind of clip, by owner: the ids of A and of B. */
const pairs = new Map<PropertyOwner, { a: string; b: string }>();

/** The project as the open studio has it now. */
async function liveTimeline(): Promise<EditTimeline> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return (live!.project as { timeline: EditTimeline }).timeline;
}

/**
 * Applies `edits` to the open studio in this order, each as the user's edit is (one step of its
 * history each), in one call into the page; fails when one is refused. The studio draws and saves
 * after the edits have all been made, not between them: what the check reads is the picture after
 * the last one.
 */
async function applyToStudio(...edits: TimelineEdit[]): Promise<void> {
  const refused = await page.evaluate((applied) => {
    for (const edit of applied) {
      const reason = window.__ordTestEdit!(edit);
      if (reason !== null) return `${edit.op} was refused: ${reason}`;
    }
    return null;
  }, edits);
  if (refused !== null) throw new Error(`The edit ${refused}`);
}

const clipOf = (timeline: EditTimeline, id: string): AnyClip =>
  clipsOf(timeline).find((clip) => clip.id === id)!;

/** Clears the selection with a click on the black around the picture: a selected clip is drawn on the monitor. */
async function clearSelection(): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
  const black =
    canvas.x - stage.x > 12
      ? { x: stage.x + 6, y: stage.y + stage.height / 2 }
      : { x: stage.x + stage.width / 2, y: stage.y + 6 };
  await page.mouse.click(black.x, black.y);
}

/** How often the preview is asked whether the frame is there, ms: the frames are drawn within a few hundred ms. */
const POLL_MS = 20;

/** What the preview draws at video time `ms`, as a hash, after the studio has taken up the edits made. */
async function pictureAt(ms: number): Promise<string> {
  await clearSelection();
  // The preview takes the project from the next animation frame; a seek to another frame and back
  // makes sure the frame read is drawn from the project as it is now.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await previewHash(page, ms + 7 * FRAME_MS, 60_000, POLL_MS);
  return previewHash(page, ms, 60_000, POLL_MS);
}

/** The video time in the middle of B. */
const middleOf = (timeline: EditTimeline, owner: PropertyOwner): number => {
  const b = clipOf(timeline, pairs.get(owner)!.b);
  return Math.round((b.start + durationOf(b) / 2) / FRAME_MS) * FRAME_MS;
};

/**
 * The kinds of clips whose B the picture of this project does not show, and why: the unit test and
 * the inspector check cover them, the picture cannot. A kind that gets seen is deleted from here.
 */
const NOT_SEEN: Readonly<Record<string, string>> = {
  'element:skip': 'It shows only while the play offers to skip its intro.',
  'element:countdown': 'It shows only in the moments before the play starts or resumes.',
};

/**
 * The beatmap's storyboard, for the whole song: a square at the left edge of the 4:3 area behind
 * the objects, and a smaller one in its middle in front of them (the Overlay, which the front
 * storyboard clip draws), so that the two cover nothing the square alone did not; and a sample
 * every 250 ms, which the storyboard's sound clips play. It asks for the skin's pictures, so its
 * clips have a skin of their own (no skin has these two pictures: they stay the beatmap's).
 */
const OSB = [
  '[General]',
  'UseSkinSprites: 1',
  '',
  '[Events]',
  'Sprite,Background,Centre,"square.png",40,240',
  ' F,0,-60000,600000,1',
  'Sprite,Overlay,Centre,"front.png",40,240',
  ' F,0,-60000,600000,1',
  ...Array.from({ length: 46_000 / 250 }, (_, i) => `Sample,${i * 250},0,"boom.wav",80`),
  '',
].join('\n');

const known = new Set(KNOWN_VIOLATIONS.map((entry) => `${entry.property} @ ${entry.owner}`));

beforeAll(async () => {
  app = await launchWithLongMap(undefined, undefined, undefined, undefined, {
    files: [
      { name: 'Synthetic Artist - Preview Song (Test Mapper).osb', data: OSB },
      { name: 'square.png', data: solidPng(64, 64, [255, 0, 0, 255]) },
      { name: 'front.png', data: solidPng(24, 24, [0, 0, 255, 255]) },
      { name: 'boom.wav', data: toneWav(120) },
    ],
  });
  page = app.page;
  // The play is Auto's, with HD: the mods element has something to draw. Not DT: the shorter play
  // would put the pictures read below within two frames of the cut between the two playfields,
  // where the cursor's trail starts anew once their settings differ.
  await page.click('[data-subtab="auto"]');
  await page.click('[data-auto-mod="HD"]');
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      let timeline = project.timeline;
      // The play is split last: what is added over it then spans the whole play, as the clips of
      // a new project do, and every B is after every A.
      const ordered = [...OWNERS.filter((owner) => owner !== 'playfield'), 'playfield' as const];
      for (const owner of ordered) {
        const pair = pairOf(timeline, ctx, owner, null);
        timeline = pair.timeline;
        pairs.set(owner, { a: pair.a.id, b: pair.b.id });
      }
      // Text, pictures and videos all start in the middle of the picture: B of a text and of a
      // picture stand aside, so that the placeholder of the video's missing file does not hide them.
      for (const [owner, position] of [
        ['element:text', [-560, -300]],
        ['element:image', [560, -300]],
      ] as const) {
        timeline = run(
          timeline,
          {
            op: 'setProperty',
            clip: pairs.get(owner)!.b,
            property: 'position',
            at: null,
            value: position,
          },
          ctx,
        );
      }
      project.timeline = timeline;
    },
  );
  await page.waitForSelector('[data-studio="inspector"]');
}, 180_000);

afterAll(async () => {
  await app?.launched.close();
});

/** What the inspector shows now: the setting each control is in the row of, and every row. */
async function inspectorRows(): Promise<{
  controls: { prop: string | null; what: string }[];
  rows: string[];
}> {
  await waitForInspector(page);
  return page.evaluate(() => {
    const root = document.querySelector('[data-studio="inspector"]')!;
    const operable =
      'input, textarea, [role="switch"], [role="radiogroup"], .select__btn, [data-style]';
    return {
      controls: [...root.querySelectorAll(operable)].map((node) => ({
        prop: node.closest('[data-prop]')?.getAttribute('data-prop') ?? null,
        what: `${node.tagName.toLowerCase()} ${
          node.getAttribute('aria-label') ?? node.getAttribute('data-field') ?? ''
        }`.trim(),
      })),
      rows: [...root.querySelectorAll('[data-prop]')].map((node) =>
        node.getAttribute('data-prop')!,
      ),
    };
  });
}

/** Opens every folder of tracks of the time line, so that every track's header is on the page. */
async function expandTracks(): Promise<void> {
  for (let tries = 0; tries < 20; tries++) {
    const pressed = await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>(
        '[data-act="collapse"][aria-label^="Expand"]',
      );
      button?.click();
      return button !== null;
    });
    if (!pressed) return;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }
}

/** Every `data-prop` the catalogue and the project edits name. */
function namedProps(): Set<string> {
  const names = new Set<string>(PROJECT_EDITS.map((edit) => edit.id));
  for (const property of clipProperties(BUILTIN_STYLES)) {
    names.add(property.id);
    if (property.row !== null) names.add(property.row);
  }
  return names;
}

describe('the pairs of clips in the open project', () => {
  it('has a pair for every kind of clip, with B after A', async () => {
    const timeline = await liveTimeline();
    for (const owner of OWNERS) {
      const pair = pairs.get(owner)!;
      const a = clipOf(timeline, pair.a);
      const b = clipOf(timeline, pair.b);
      expect(a, `${owner}: clip A`).toBeDefined();
      expect(b, `${owner}: clip B`).toBeDefined();
      expect(b.start, `${owner}: B after A`).toBeGreaterThan(a.start);
    }
  });
});

describe('the inspector', () => {
  it('names the setting of every control of the project panel, and every row is in the catalogue', async () => {
    const named = namedProps();
    const { controls, rows } = await inspectorRows();
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.filter((control) => control.prop === null)).toEqual([]);
    expect(rows.filter((row) => !named.has(row))).toEqual([]);
    for (const edit of PROJECT_EDITS.filter((entry) => entry.surface === 'project panel')) {
      expect(rows, `the row of ${edit.id}`).toContain(edit.id);
    }
  });

  it('names the setting of every control of a track panel', async () => {
    const named = namedProps();
    for (const [track, wanted] of [
      ['keys', ['track:name', 'track:locked', 'track:disabled']],
      ['gameplay-audio', ['track:name', 'track:locked', 'track:muted', 'track:volume']],
    ] as const) {
      await expandTracks();
      await page.click(`.tl-head--track[data-track="${track}"] .tl-label`);
      const { controls, rows } = await inspectorRows();
      expect(
        controls.filter((control) => control.prop === null),
        track,
      ).toEqual([]);
      expect(
        rows.filter((row) => !named.has(row)),
        track,
      ).toEqual([]);
      for (const prop of wanted) expect(rows, `${track}: ${prop}`).toContain(prop);
    }
  });

  it('names the setting of every control of a clip of each kind, and has a row for each of its settings', async () => {
    const named = namedProps();
    const timeline = await liveTimeline();
    const properties = clipProperties(BUILTIN_STYLES);
    const problems: string[] = [];
    for (const owner of OWNERS) {
      const a = clipOf(timeline, pairs.get(owner)!.a);
      await clickClip(page, a.id);
      if ((await page.locator(THEME_FOLD).count()) > 0) {
        // Folded, the Theme section's one control is the heading's accent swatch; open, it has every item.
        await setThemeOpen(page, false);
        const folded = await inspectorRows();
        for (const control of folded.controls.filter((entry) => entry.prop === null)) {
          problems.push(
            `${owner}: the control "${control.what}" of the folded Theme has no data-prop`,
          );
        }
        if (!folded.rows.includes('theme:accent')) {
          problems.push(`${owner}: the folded Theme has no swatch for theme:accent`);
        }
        await setThemeOpen(page, true);
        await setOutlineOpen(page, true);
        await setShadowOpen(page, true);
      }
      const { controls, rows } = await inspectorRows();
      for (const control of controls.filter((entry) => entry.prop === null)) {
        problems.push(`${owner}: the control "${control.what}" has no data-prop`);
      }
      for (const row of new Set(rows.filter((entry) => !named.has(entry)))) {
        problems.push(`${owner}: the row "${row}" is not in the catalogue`);
      }
      for (const property of properties) {
        if (!property.owners.includes(owner) || property.row === null) continue;
        if (!property.applies(a, BUILTIN_STYLES)) continue;
        // The board data of a clip that shows no place (a text without `{rank}`) has no section.
        if (
          property.row.startsWith('option:') &&
          isBoardDataKey(property.row.slice('option:'.length)) &&
          (a.kind === 'element' || a.kind === 'scene') &&
          !readsBoard(BUILTIN_STYLES, {
            type: a.kind === 'scene' ? a.scene : a.type,
            styleId: a.styleId,
            options: a.options,
          })
        ) {
          continue;
        }
        if (!rows.includes(property.row)) {
          problems.push(`${owner}: no row "${property.row}" for ${property.id}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

/** The first sample of every property that applies to A, in the order the edits are made (the style last, so the options are of the style the pair has). */
async function editsOfA(owner: PropertyOwner): Promise<TimelineEdit[]> {
  const ctx = contextFor(BUILTIN_STYLES, factsOf(await liveTimeline()));
  let timeline = await liveTimeline();
  const id = pairs.get(owner)!.a;
  const properties = clipProperties(BUILTIN_STYLES).sort(
    (x, y) => Number(x.id === 'style') - Number(y.id === 'style'),
  );
  const edits: TimelineEdit[] = [];
  for (const property of properties) {
    if (!property.owners.includes(owner) || known.has(`${property.id} @ ${owner}`)) continue;
    const a = clipOf(timeline, id);
    if (!property.applies(a, BUILTIN_STYLES)) continue;
    const sample = property.samples(a, BUILTIN_STYLES)[0];
    if (sample === undefined) continue;
    const track = [...timeline.video, ...timeline.audio].find((entry) =>
      entry.clips.some((clip) => clip.id === id),
    )!;
    const edit = property.edit({ clip: a, track }, sample);
    const result = applyEdit(timeline, edit, ctx);
    if (!result.ok) throw new Error(`${property.id} of ${owner}: ${result.reason}`);
    timeline = result.timeline;
    edits.push(edit);
  }
  return edits;
}

describe('the picture of a clip', () => {
  it(
    'stays as it was in B when every setting of A is edited, and changes when B is edited',
    { timeout: 600_000 },
    async () => {
      const owners = OWNERS.filter((owner) => !SOUND_OWNERS.has(owner));
      const start = await liveTimeline();
      const dimEdit = (clip: string, value: number): TimelineEdit => ({
        op: 'setProperty',
        clip,
        property: 'opacity',
        at: null,
        value,
      });
      const dim = (clip: string, value: number): Promise<void> =>
        applyToStudio(dimEdit(clip, value));
      const unseen: string[] = [];
      // B drawn differently must give another picture, or the pair is not seen and nothing is proven.
      // This pass is also the warm-up of the preview: what a clip draws from (fonts, the play's data)
      // arrives with its first draw, so the pictures to compare with are taken after it.
      for (const owner of owners) {
        const at = middleOf(start, owner);
        const b = pairs.get(owner)!.b;
        const before = await pictureAt(at);
        await dim(b, 0.4);
        if ((await pictureAt(at)) === before) unseen.push(owner);
        await dim(b, 1);
      }
      const baselines = new Map<number, string>();
      for (const owner of owners) {
        const at = middleOf(start, owner);
        if (baselines.has(at)) continue;
        baselines.set(at, await pictureAt(at));
        // The same frame read again is the same picture, or no comparison below means anything.
        expect(await pictureAt(at), `the picture at ${at} ms, read twice`).toBe(baselines.get(at));
      }
      const unchanged: string[] = [];
      const notAsAtStart: string[] = [];
      let edited = 0;
      for (const owner of owners) {
        const at = middleOf(start, owner);
        const b = pairs.get(owner)!.b;
        await applyToStudio(dimEdit(b, 0.4), dimEdit(b, 1));
        // Edits of the kinds before this one, or of B put back, must have left the picture as it was.
        if ((await pictureAt(at)) !== baselines.get(at)) {
          notAsAtStart.push(owner);
          continue;
        }
        const edits = await editsOfA(owner);
        await applyToStudio(...edits);
        edited += edits.length;
        if ((await pictureAt(at)) !== baselines.get(at)) unchanged.push(owner);
      }
      expect(
        notAsAtStart,
        'kinds whose picture was not the first one when their turn came (an edit of an earlier kind reached it)',
      ).toEqual([]);
      expect(unchanged, 'kinds of clips whose B is drawn differently after A is edited').toEqual(
        [],
      );
      expect(unseen.sort(), 'kinds of clips whose B is not seen in the picture').toEqual(
        Object.keys(NOT_SEEN).sort(),
      );
      expect(edited, 'the settings of A that were edited').toBeGreaterThan(200);
      // Everything together: after all the edits the pictures of all the pairs are still the first ones.
      for (const [at, hash] of baselines) expect(await pictureAt(at), `at ${at} ms`).toBe(hash);
    },
  );
});

describe('the sound of a clip', () => {
  /** The one-shots of B in the studio's audio schedule: those it starts, on its track, in its span. */
  async function shotsOfB(owner: PropertyOwner): Promise<string> {
    const timeline = await liveTimeline();
    const id = pairs.get(owner)!.b;
    const b = clipOf(timeline, id);
    const track = timeline.audio.find((entry) => entry.clips.some((clip) => clip.id === id))!;
    const schedule = await page.evaluate(() => window.__ordTestSchedule?.() ?? null);
    if (schedule === null) throw new Error('No project is open');
    const end = b.start + durationOf(b);
    const own = (schedule as AudioSchedule).oneShots.filter(
      (shot) => shot.track === track.id && shot.at >= b.start && shot.at < end,
    );
    return JSON.stringify(own);
  }

  it(
    "keeps B's storyboard sounds as they were when every setting of A is edited, and changes them when B is edited",
    { timeout: 120_000 },
    async () => {
      const owner = 'storyboardAudio';
      const b = pairs.get(owner)!.b;
      const before = await shotsOfB(owner);
      // B plays the storyboard's samples, or nothing is proven.
      expect(JSON.parse(before).length, 'the samples B plays').toBeGreaterThan(10);
      const gain = (gainDb: number): TimelineEdit => ({
        op: 'setClip',
        clip: b,
        patch: { gainDb },
        alone: true,
      });
      await applyToStudio(gain(-6));
      expect(await shotsOfB(owner), 'B with its own gain changed').not.toBe(before);
      await applyToStudio(gain(0));
      expect(await shotsOfB(owner)).toBe(before);
      const edits = await editsOfA(owner);
      expect(edits.length, 'the settings of A that were edited').toBeGreaterThan(4);
      await applyToStudio(...edits);
      expect(await shotsOfB(owner), 'B after every setting of A was edited').toBe(before);
    },
  );
});
