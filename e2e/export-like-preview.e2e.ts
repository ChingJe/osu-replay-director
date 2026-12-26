// An export draws what the preview draws, bit for bit, for one project that holds every choice a
// clip makes on its own, exported once and compared at named moments.
import { cardClipsOf, elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ICON_SKIN, importIconSkins } from './mod-icons-skins.ts';
import { clearSelection, settle, waitForModIcons } from './mod-icons-wait.ts';
import { FRAME_MS, comparePreviewWithExport, onFrameGrid, playStart } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';

/** Where every clip that is cut in two is cut, ms after the start of the range. */
const CUT_MS = 1000;
/** How long the second playfield clip fades in from the cut, ms. */
const FADE_MS = 600;
/** Where the text that writes {skin} ends, ms after the start of the range. */
const TEXT_END_MS = 2000;
/** Where the failure effect starts and how long it is, ms. */
const FAIL_AT = 2000;
const FAIL_MS = 600;
/** Where the first results card is moved to (by whole frames) and where it is cut in two, ms. */
const CARD_AT = 2700;
const CARD_CUT_MS = 3700;
/** The part of the video that is exported, ms. */
const SPAN_MS = 4400;

/**
 * The frames compared, ms after the start of the range. The first is 45 frames in: a frame
 * carries trails, glow and motion blur from the ones before it.
 */
const MOMENTS = [
  { name: 'first part', at: 800 },
  { name: 'second playfield fading in', at: 1150 },
  { name: 'second playfield half faded in', at: 1300 },
  { name: 'second part', at: 1800 },
  { name: 'failure effect', at: 2300 },
  { name: 'first results card', at: 3150 },
  { name: 'second results card', at: 4200 },
] as const;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;

const byStart = <T extends { start: number }>(clips: T[]): T[] =>
  clips.sort((a, b) => a.start - b.start);
const plays = (timeline: EditTimeline) => byStart(playfieldClipsOf(timeline));
const elementsOf = (timeline: EditTimeline, type: string, styleId?: string): ElementClip[] =>
  byStart(
    elementClipsOf(timeline).filter(
      (clip) => clip.type === type && (styleId === undefined || clip.styleId === styleId),
    ),
  );
const resultsCards = (timeline: EditTimeline): SceneClip[] =>
  byStart(cardClipsOf(timeline).filter((clip) => clip.scene === 'results'));

const timelineNow = async (): Promise<EditTimeline> => (await savedProject(page)).project.timeline;

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

async function cut(
  id: string,
  at: number,
  alone: boolean,
  of: (timeline: EditTimeline) => unknown[],
  count: number,
): Promise<void> {
  // A clip linked to one cut before is already cut with it.
  if (of(await timelineNow()).length === count) return;
  await edit({ op: 'split', clips: [id], at, alone });
  await savedWhen(page, (timeline) => of(timeline).length === count);
}

async function added(change: Record<string, unknown>): Promise<string> {
  const ids = (timeline: EditTimeline) =>
    timeline.video.flatMap((track) => track.clips.map((clip) => clip.id));
  const known = new Set(ids(await timelineNow()));
  await edit(change);
  const after = await savedWhen(page, (timeline) => ids(timeline).some((id) => !known.has(id)));
  return ids(after).find((id) => !known.has(id))!;
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await fakeOnlineAnswers(launched, {});
  await page.click('[data-subtab="auto"]');
  await page.click('[data-auto-mod="HD"]');
  await page.click('[data-auto-mod="DT"]');
  await page.$eval('[data-field="auto-speed"]', (input) => {
    (input as HTMLInputElement).value = '1.3';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await importIconSkins(launched);
  await openStudioWith(
    page,
    true,
    (saved) => onFrameGrid(playStart(saved.project.timeline)),
    (project, start) => {
      project.inOut = { in: start, out: start + SPAN_MS };
    },
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await settle(page);

  const iconSkin = (await invoke(page, 'library.listSkins', {})).find(
    (skin) => skin.name === ICON_SKIN,
  )!.id;
  // The Mods element covers the play it is added over, so it comes before the play is cut.
  const mods = (t: EditTimeline) => elementsOf(t, 'mods');
  await added({ op: 'addElement', type: 'mods', at: from });
  const timeline = await timelineNow();

  await cut(plays(timeline)[0]!.id, from + CUT_MS, false, plays, 2);
  const second = plays(await timelineNow())[1]!;
  await edit({ op: 'setPlayfieldLook', clips: [second.id], patch: { skinId: 'builtin:flat' } });
  await edit({ op: 'setClip', clip: second.id, patch: { fadeInMs: FADE_MS }, alone: true });
  const text = await added({ op: 'addElement', type: 'text', at: from });
  await edit({ op: 'trim', clips: [text], edge: 'end', to: from + TEXT_END_MS, alone: false });
  await edit({ op: 'setLook', clips: [text], option: { key: 'text', value: '{skin}' } });

  const boards = (t: EditTimeline) => elementsOf(t, 'leaderboard');
  await cut(boards(await timelineNow())[0]!.id, from + CUT_MS, false, boards, 2);
  await edit({
    op: 'setModIcons',
    clips: boards(await timelineNow()).map((clip) => clip.id),
    skinId: iconSkin,
  });

  await cut(mods(await timelineNow())[0]!.id, from + CUT_MS, false, mods, 2);
  const firstMods = mods(await timelineNow())[0]!.id;
  await edit({ op: 'setLook', clips: [firstMods], styleId: 'builtin:mods.block' });
  await edit({ op: 'setLook', clips: [firstMods], option: { key: 'speed', value: false } });
  await edit({ op: 'setLook', clips: [firstMods], option: { key: 'align', value: 'left' } });

  const scores = (t: EditTimeline) => elementsOf(t, 'score', 'builtin:score.skin');
  await cut(scores(await timelineNow())[0]!.id, from + CUT_MS, true, scores, 2);
  await edit({
    op: 'setClipSkin',
    clips: [scores(await timelineNow())[1]!.id],
    skinId: 'builtin:neon',
  });

  const tracks = (await timelineNow()).video.length;
  await edit({ op: 'addTrack', kind: 'video', index: tracks, group: null });
  const fail = await added({
    op: 'addClip',
    track: (await timelineNow()).video.at(-1)!.id,
    clip: {
      kind: 'fail',
      start: from + FAIL_AT,
      disabled: false,
      name: null,
      fadeInMs: 0,
      fadeOutMs: 0,
      duration: FAIL_MS,
      transform: {
        rect: null,
        position: { value: [0, 0], keys: [] },
        scale: { value: 1, keys: [] },
        rotation: { value: 0, keys: [] },
        opacity: { value: 1, keys: [] },
        crop: { value: [0, 0, 0, 0], keys: [] },
      },
      look: plays(timeline)[0]!.look,
    },
  });
  await edit({ op: 'setPlayfieldLook', clips: [fail], patch: { skinId: 'builtin:neon' } });

  const card = resultsCards(timeline)[0]!;
  await edit({ op: 'move', clips: [card.id], delta: from + CARD_AT - card.start, alone: true });
  await savedWhen(page, (t) => Math.abs(resultsCards(t)[0]!.start - from - CARD_AT) < FRAME_MS);
  await cut(card.id, from + CARD_CUT_MS, true, resultsCards, 2);
  await edit({
    op: 'setModIcons',
    clips: resultsCards(await timelineNow())
      .slice(0, 2)
      .map((clip) => clip.id),
    skinId: iconSkin,
  });

  // The preview draws the icons only once they are read, which the selected clip's row shows.
  const board = boards(await timelineNow())[0]!.id;
  await clickClip(page, board);
  await waitForInspector(page, [board]);
  await waitForModIcons(page, 'some');
  await clearSelection(page);
  await settle(page);
}, 600_000);

afterAll(async () => {
  await launched?.close();
});

describe('the project', () => {
  it('holds every choice the export is compared for', async () => {
    const timeline = await timelineNow();
    const iconSkin = (await invoke(page, 'library.listSkins', {})).find(
      (skin) => skin.name === ICON_SKIN,
    )!.id;
    expect(plays(timeline).map((clip) => clip.look.skinId)).toEqual([
      'builtin:clean',
      'builtin:flat',
    ]);
    expect(plays(timeline)[1]!.fadeInMs).toBe(FADE_MS);
    expect(elementsOf(timeline, 'text').some((clip) => clip.options.text === '{skin}')).toBe(true);
    expect(elementsOf(timeline, 'leaderboard').map((clip) => clip.skinId)).toEqual([
      iconSkin,
      iconSkin,
    ]);
    expect(elementsOf(timeline, 'mods').map((clip) => clip.styleId)).toEqual([
      'builtin:mods.block',
      'builtin:mods.arc',
    ]);
    expect(elementsOf(timeline, 'score', 'builtin:score.skin').map((clip) => clip.skinId)).toEqual([
      'builtin:clean',
      'builtin:neon',
    ]);
    const fail = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'fail');
    expect(fail).toMatchObject({
      start: from + FAIL_AT,
      duration: FAIL_MS,
      look: { skinId: 'builtin:neon' },
    });
    const cards = resultsCards(timeline).slice(0, 2);
    expect(cards.map((clip) => clip.skinId)).toEqual([iconSkin, iconSkin]);
    expect(Math.abs(cards[0]!.start - from - CARD_AT)).toBeLessThan(FRAME_MS);
    expect(cards[1]!.start).toBeCloseTo(from + CARD_CUT_MS, 0);
  });
});

describeWithFfmpeg('an export of the project', () => {
  it('draws every moment as the preview draws it, bit for bit', async () => {
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [...MOMENTS],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(MOMENTS.length);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
