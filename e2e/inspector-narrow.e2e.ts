// End-to-end check that the studio's inspector, dragged to its narrowest (248 px), follows the
// panel's width for every kind of selection: each clip of the time line (the three cards, the
// results and failure cards, the background, the gameplay clip, the HUD elements, the audio
// clips), several clips selected together, the project panel and the thumbnail's Properties. No
// element is wider than the panel, so the panel has no sideways scroll.
import { BUILTIN_STYLES } from '@ord/core';
import type { EditTimeline, VideoClip } from '@ord/core/edit';
import { mkdir, rename, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { waitForInspector } from './inspector.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makeLongVideo } from './test-videos.ts';
import { addFileThroughPanel, putRowOnTimeline, untilFileRead } from './media-panel.ts';
import { answerImportDialog } from './launch.ts';
import { contextFor, pairOf } from '../packages/web/test/clip-independence-pairs.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { clickClip } from './studio-elements.ts';
import { saveShot } from './shots.ts';
import { setInspectorWidth } from './theme-section.ts';
import { calendarNow } from './timing.ts';

let app: PreviewApp;
let page: Page;

/** A file name with no space in it that is far wider than the panel: it can only be broken inside. */
const LOST_NAME = `${'Long_Sound_File_'.repeat(4)}.mp3`;

/** The smallest width the inspector can be dragged to. */
const NARROWEST = 248;

/** The play's facts as the project's time line says them (the synthetic map is 40 s long). */
function factsOf(timeline: EditTimeline) {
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

beforeAll(async () => {
  app = await launchWithLongMap();
  page = app.page;
  // A play that is not failed has no failure effect: one is added, as a hand-made project has.
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
      project.timeline = pairOf(project.timeline, ctx, 'fail', null).timeline;
      // A sound file the library does not have: its clip is "Media offline".
      project.timeline.audio.push({
        id: 'lost-sounds',
        kind: 'audio',
        name: '',
        group: null,
        locked: false,
        muted: false,
        volumeDb: 0,
        clips: [
          {
            id: 'lost-sound',
            kind: 'media',
            start: 0,
            disabled: false,
            name: null,
            gainDb: 0,
            fadeInMs: 0,
            fadeOutMs: 0,
            volume: [],
            source: {
              kind: 'asset',
              asset: { sha256: '0'.repeat(64), type: 'mp3', name: LOST_NAME },
            },
            inPoint: 0,
            duration: 2000,
            stream: 0,
            loop: false,
            speed: 1,
            keepPitch: true,
          },
        ],
      });
    },
  );
  await page.waitForSelector('[data-clip]');
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
});

/**
 * What of `panel` is wider than it: the panel's own sideways scroll, and the elements whose right
 * edge is past the panel's (the colour input of a swatch is larger than the swatch, which clips it).
 */
async function overflowOf(panel: string): Promise<{ scroll: number; over: string[] }> {
  return page.$eval(panel, (node) => {
    // The right edge of the part the content lives in: a vertical scrollbar takes the rest.
    const edge = node.getBoundingClientRect().left + node.clientLeft + node.clientWidth;
    return {
      scroll: node.scrollWidth - node.clientWidth,
      over: [...node.querySelectorAll('*')]
        .filter((child) => child.parentElement?.closest('.studio-swatch') == null)
        .filter((child) => child.getBoundingClientRect().width > 0)
        .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
        .slice(0, 6)
        .map((child) => {
          const row = child.closest('[data-prop]')?.getAttribute('data-prop');
          const name = child.getAttribute('data-field') ?? child.getAttribute('data-act');
          return `${child.tagName}.${child.className}|${row}|${name}|${child.textContent?.slice(0, 20)}|${Math.round(child.getBoundingClientRect().right - edge)}`;
        }),
    };
  });
}

/** Selects the clips `ids` together (Alt picks one clip; Control adds). */
async function selectTogether(ids: readonly string[]): Promise<void> {
  for (const id of ids) await clickClip(page, id);
  for (const [at, id] of ids.entries()) {
    await page
      .locator(`[data-clip="${id}"]`)
      .first()
      .click({ modifiers: at === 0 ? ['Alt'] : ['Control', 'Alt'] });
  }
  await waitForInspector(page);
}

/** The options of the inspector's segmented controls whose label does not fit in them. */
async function cutOptions(): Promise<string[]> {
  return page.$$eval('[data-studio="inspector"] .segmented button', (buttons) =>
    buttons
      .filter((button) => button.scrollWidth > button.clientWidth)
      .map((button) => button.textContent ?? ''),
  );
}

/** The name of every option of the built-in styles. */
const OPTION_NAMES = [
  ...new Set(BUILTIN_STYLES.styles.flatMap((style) => style.options.map((spec) => spec.label))),
];

type Added = Extract<VideoClip, { kind: 'element' }>['type'];

/** Adds a `type` element and draws it in a built-in style that has the option `name`. */
async function showOption(type: Added, name: string): Promise<void> {
  const style = BUILTIN_STYLES.styles.find(
    (one) => one.type === type && one.options.some((spec) => spec.label === name),
  );
  expect(style, `a ${type} style with the option ${name}`).toBeDefined();
  const add = { op: 'addElement' as const, type, at: 0 };
  expect(await page.evaluate((edit) => window.__ordTestEdit!(edit), add)).toBeNull();
  const clip = (
    await savedWhen(page, (t) => elementsOf(t, type).length > 0).then((t) => elementsOf(t, type))
  ).at(-1)!;
  await clickClip(page, clip.id);
  const change = { op: 'setLook' as const, clips: [clip.id], styleId: style!.id };
  expect(await page.evaluate((edit) => window.__ordTestEdit!(edit), change)).toBeNull();
  await waitForInspector(page, [clip.id]);
}

function elementsOf(timeline: EditTimeline, type: Added): VideoClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'element' && clip.type === type);
}

/** The row of the inspector that is labelled `name`, scrolled into view. */
async function rowNamed(name: string): Promise<void> {
  await page
    .locator('[data-studio="inspector"] .studio-row', { hasText: name })
    .first()
    .evaluate((row) => row.scrollIntoView({ block: 'center' }));
}

/** A row of a panel to give other names: by default a switch row of a style's options. */
interface RowSite {
  readonly panel: string;
  readonly row: string;
}

const OPTION_ROW: RowSite = {
  panel: '[data-studio="inspector"]',
  row: '.studio-row[data-prop^="option:"]:has(.switch)',
};

/**
 * A real row given each of `names` in turn: the names that are not shown whole, are over a
 * control of the row or make it wider than the panel, and how high the label and the row are.
 */
async function rowsNamed(names: readonly string[], site: RowSite = OPTION_ROW) {
  return page.$eval(
    site.panel,
    (panel, { all, selector }) => {
      const real = panel.querySelector(selector)!;
      const row = real.cloneNode(true) as HTMLElement;
      real.after(row);
      const label = row.querySelector<HTMLElement>('.studio-row__label')!;
      const edge = panel.getBoundingClientRect().left + panel.clientLeft + panel.clientWidth;
      const cut: string[] = [];
      const heights: Record<string, { label: number; row: number }> = {};
      for (const name of all) {
        label.firstChild!.textContent = name;
        const text = document.createRange();
        text.selectNode(label.firstChild!);
        const box = label.getBoundingClientRect();
        const shown = [...text.getClientRects()].every(
          (line) => line.right <= box.right + 0.5 && line.bottom <= box.bottom + 0.5,
        );
        const parts = [...row.children].map((part) => part.getBoundingClientRect());
        const past = Math.max(...parts.map((part) => part.right - edge));
        const over = [...row.children].some((part) => {
          const other = part.getBoundingClientRect();
          return (
            part !== label &&
            other.left < box.right - 0.5 &&
            other.right > box.left + 0.5 &&
            other.top < box.bottom - 0.5 &&
            other.bottom > box.top + 0.5
          );
        });
        if (!shown || over || label.scrollWidth > label.clientWidth || past > 0.5) cut.push(name);
        heights[name] = { label: box.height, row: row.getBoundingClientRect().height };
      }
      row.remove();
      return { cut, heights };
    },
    { all: names, selector: site.row },
  );
}

/** A real row of `site` shows a name of two lines whole, beside or under its controls. */
async function showsTwoLines(site: RowSite, name: string): Promise<void> {
  const { cut, heights } = await rowsNamed(['Name', name], site);
  expect(cut, site.row).toEqual([]);
  expect(heights[name]!.label, site.row).toBeGreaterThan(1.5 * heights['Name']!.label);
  expect(heights[name]!.row, site.row).toBeGreaterThanOrEqual(heights[name]!.label);
}

/** Longer than a whole line of the narrowest panel, for the rows whose label has all of it. */
const TWO_LINE_SENTENCE = 'Dim the part of the graph that the play has not yet reached at all';

/** Drags the inspector to its narrowest and waits until it is marked narrow. */
async function narrowest(): Promise<void> {
  await setInspectorWidth(page, NARROWEST);
  await page.waitForSelector('.studio-insp[data-narrow]');
}

describe('the inspector at its narrowest width', () => {
  it('has no sideways overflow for any clip of the time line', async () => {
    const timeline = await savedTimeline(page);
    const ids = [...timeline.video, ...timeline.audio].flatMap((track) =>
      track.clips.map((clip) => clip.id),
    );
    // The fixture has every kind of clip the inspector shows: the cards, the results and failure
    // cards, the background, the gameplay clip, the HUD elements and the audio.
    const kinds = new Set(
      [...timeline.video, ...timeline.audio].flatMap((track) =>
        track.clips.map((clip) => clip.kind),
      ),
    );
    for (const kind of ['scene', 'background', 'playfield', 'fail', 'element', 'gameplayAudio']) {
      expect([...kinds], `a ${kind} clip in the project`).toContain(kind);
    }
    for (const id of ['player-card', 'beatmap-card', 'results']) expect(ids).toContain(id);
    // At its default width (300 px) the inspector is not narrow: its usual look stays.
    expect(Math.round((await page.locator('.studio-insp').boundingBox())!.width)).toBe(300);
    expect(await page.locator('.studio-insp[data-narrow]').count()).toBe(0);
    await narrowest();
    const wide: Record<string, unknown> = {};
    for (const id of ids) {
      await clickClip(page, id);
      // The rows the fix is for were on screen: the Player section's picture rows.
      if (id === 'player-card') {
        for (const field of ['avatar', 'cover']) {
          await page.waitForSelector(`[data-studio="player-none-${field}"]`);
        }
      }
      const found = await overflowOf('[data-studio="inspector"]');
      if (found.scroll > 0 || found.over.length > 0) wide[id] = found;
    }
    expect(wide).toEqual({});
  });

  it('has none for the leaderboard in any built-in style, at the default width and at 248 px', async () => {
    const board = (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard')!;
    const styles = BUILTIN_STYLES.styles.filter((style) => style.type === 'leaderboard');
    expect(styles.length).toBeGreaterThan(1);
    const wide: Record<string, unknown> = {};
    for (const width of [300, NARROWEST]) {
      await setInspectorWidth(page, width);
      await page.waitForSelector(
        width < 300 ? '.studio-insp[data-narrow]' : '.studio-insp:not([data-narrow])',
      );
      await clickClip(page, board.id);
      for (const style of styles) {
        const change = { op: 'setLook' as const, clips: [board.id], styleId: style.id };
        expect(await page.evaluate((edit) => window.__ordTestEdit!(edit), change)).toBeNull();
        await waitForInspector(page, [board.id]);
        const found = {
          ...(await overflowOf('[data-studio="inspector"]')),
          cut: await cutOptions(),
        };
        if (found.scroll > 0 || found.over.length > 0 || found.cut.length > 0) {
          wide[`${style.id} at ${width}`] = found;
        }
      }
    }
    expect(wide).toEqual({});
  });

  it('shows every option name of the built-in styles whole, on a second line when long', async () => {
    await setInspectorWidth(page, 300);
    await showOption('playerInfo', 'Shake on a miss');
    for (const width of [200, NARROWEST, 300]) {
      await setInspectorWidth(page, width);
      const { cut, heights } = await rowsNamed(OPTION_NAMES);
      expect(cut, `at ${width}`).toEqual([]);
      const one = heights['Name']!;
      const two = heights['Shake on a miss']!;
      expect(one.row, `at ${width}`).toBe(28);
      expect(two.label, `at ${width}`).toBe(2 * one.label);
      expect(two.row, `at ${width}`).toBeGreaterThanOrEqual(two.label);
    }
    await setInspectorWidth(page, NARROWEST);
    await rowNamed('Shake on a miss');
    await saveShot(page.locator('.studio-insp'), 'option-names-player-info');
    const longest = OPTION_NAMES.reduce((a, b) => (b.length > a.length ? b : a));
    await showOption('strainGraph', longest);
    await rowNamed(longest);
    await saveShot(page.locator('.studio-insp'), 'option-names-longest');
  });

  it('wraps the name of a row with a reset, a stacked row and a switch at the end', async () => {
    await setInspectorWidth(page, NARROWEST);
    const inspector = '[data-studio="inspector"]';
    const all = await savedTimeline(page);
    await clickClip(page, elementsOf(all, 'playerInfo').at(-1)!.id);
    await waitForInspector(page);
    await showsTwoLines(
      { panel: inspector, row: '.studio-row--player:has(.player-reset)' },
      'Dim the part not played',
    );
    await clickClip(page, elementsOf(all, 'leaderboard')[0]!.id);
    await waitForInspector(page);
    await showsTwoLines({ panel: inspector, row: '.studio-row--stack' }, TWO_LINE_SENTENCE);
    await clickClip(page, all.video.find((track) => track.id === 'playfield')!.clips[0]!.id);
    await waitForInspector(page);
    await showsTwoLines({ panel: inspector, row: '.studio-row--switch' }, TWO_LINE_SENTENCE);
  });

  it('has none for several clips selected together', async () => {
    await narrowest();
    await selectTogether(['player-card', 'beatmap-card']);
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
    // A track's name is the user's text: its row stays one line, and the tip has it whole.
    const track = (await savedTimeline(page)).video.find((one) =>
      one.clips.some((clip) => clip.id === 'player-card'),
    )!;
    const name = 'My very own long track name here';
    const rename = { op: 'setTrack' as const, track: track.id, patch: { name } };
    expect(await page.evaluate((edit) => window.__ordTestEdit!(edit), rename)).toBeNull();
    await selectTogether(['player-card', 'results']);
    const label = page.locator('[data-studio="inspector"] .studio-row__label', { hasText: name });
    await label.first().hover();
    expect(await label.first().getAttribute('data-tip')).toBe(name);
    expect((await label.first().boundingBox())!.height).toBeLessThan(20);
  });

  it('has none for the project panel', async () => {
    await narrowest();
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await waitForInspector(page);
    // The project panel is what is shown now: its Master summary is on screen.
    await page.waitForSelector('[data-studio="master-summary"]');
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for the thumbnail’s Properties (its panel has a fixed width)', async () => {
    await setInspectorWidth(page, NARROWEST);
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] .thumb-props');
    expect(await overflowOf('.thumb-insp')).toEqual({ scroll: 0, over: [] });
    await page.click('.thumb-insp [data-tab="data"]');
    for (const row of ['.studio-row', '.studio-row--player']) {
      await showsTwoLines({ panel: '.thumb-insp', row }, 'Dim the part not played');
    }
  });
});

// The video of one of its states is made with ffmpeg.
describeWithFfmpeg('the inspector at its narrowest width, in the states of a selection', () => {
  beforeAll(async () => {
    // The thumbnail workspace of the test before has its own panel: back to the video's.
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('[data-clip]');
  });

  it('has none for a player card whose pictures are chosen (their framing editors are on screen)', async () => {
    await narrowest();
    await clickClip(page, 'player-card');
    const folder = path.join(app.launched.tempDir, 'pictures');
    await mkdir(folder, { recursive: true });
    const picture = path.join(folder, 'Me.png');
    await writeFile(picture, solidPng(96, 96, [255, 0, 255, 255]));
    for (const field of ['avatar', 'cover']) {
      await answerImportDialog(app.launched.app, [picture]);
      await page.click(`[data-asset-pick="${field}"]`);
      await page.waitForSelector(`[data-studio="player-frame-${field}"]`);
    }
    expect(await overflowOf('[data-studio="inspector"]')).toEqual({ scroll: 0, over: [] });
  });

  it('has none for a track, several tracks, a stretch of empty time, a transition and a lost file', async () => {
    await narrowest();
    const found: Record<string, unknown> = {};
    const check = async (state: string, ready: string): Promise<void> => {
      await page.waitForSelector(ready);
      const now = await overflowOf('[data-studio="inspector"]');
      if (now.scroll > 0 || now.over.length > 0) found[state] = now;
    };
    // A track (its name, flags and, on a sound track, the volume), then two tracks together.
    await page.click('.tl-head--track[data-track="playfield"] .tl-label');
    await check('video track', '[data-field="track-name"]');
    const audio = (await savedTimeline(page)).audio[0]!.id;
    await page.click(`.tl-head--track[data-track="${audio}"] .tl-label`);
    await check('audio track', '[data-field="track-volume"]');
    await page.click('.tl-head--track[data-track="playfield"] .tl-label', {
      modifiers: ['Control'],
    });
    await check('tracks', '[data-studio="group-tracks"]');
    // A transition.
    const block = page.locator('.tl-transition:not([data-preview])').first();
    await block.evaluate((node) => node.scrollIntoView({ block: 'nearest', inline: 'center' }));
    await clickClip(page, 'player-card');
    await block.click({ force: true });
    await check('transition', '[data-studio="transition-play"]');
    // The lost file's clip.
    await clickClip(page, 'lost-sound');
    await check('lost file', '.studio-problem [data-studio="replace-file"]');
    // A picture and a video file on the time line (their transform, curve and fade rows), with
    // a file name that has no space in it.
    const folder = path.join(app.launched.tempDir, 'media');
    await mkdir(folder, { recursive: true });
    const long = 'Picture_File_Name_'.repeat(3);
    await writeFile(path.join(folder, `${long}.png`), solidPng(64, 36, [200, 40, 40, 255]));
    makeLongVideo(path.join(folder, `${long}.mp4`), 3);
    await page.click('[data-tab="media"]');
    for (const [name, found] of [
      [`${long}.png`, (clip: VideoClip) => clip.kind === 'element' && clip.type === 'image'],
      [`${long}.mp4`, (clip: VideoClip) => clip.kind === 'element' && clip.type === 'video'],
    ] as const) {
      const file = path.join(folder, name);
      // Linked in place, and old enough to be linked rather than copied.
      const then = new Date(calendarNow() - 60_000);
      await utimes(file, then, then);
      // Only a video or a sound can be linked; a picture is copied.
      const linked = name.endsWith('.mp4');
      await addFileThroughPanel(app.launched, file, linked ? 'link' : 'copy');
      await putRowOnTimeline(page, name);
      const timeline = await savedWhen(page, (t) =>
        t.video.some((track) => track.clips.some(found)),
      );
      const made = timeline.video.flatMap((track) => track.clips).find(found)!;
      await clickClip(page, made.id);
      await page.waitForSelector('[data-studio="inspector"] [data-field="prop-opacity"]');
      await check(name, `[data-file="name"]`);
      if (!linked) continue;
      // The file taken away: the panel says "Media offline" with its long name.
      await untilFileRead(page.locator('[data-media]', { hasText: name }).first());
      await rename(file, `${file}.moved`);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForSelector(`[data-clip="${made.id}"][data-offline="true"]`);
      await clickClip(page, made.id);
      await check(`${name} offline`, '.studio-problem [data-studio="replace-file"]');
    }
    // A stretch of empty time: a card deleted leaves one.
    await clickClip(page, 'beatmap-card');
    await page.keyboard.press('Delete');
    await page.waitForSelector('[data-lane="cards"] [data-gap]');
    await page.locator('[data-lane="cards"] [data-gap]').first().dblclick();
    await check('empty space', '[data-studio="close-gap"]');
    expect(found).toEqual({});
  });
});
