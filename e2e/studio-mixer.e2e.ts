// End-to-end check of the studio's mixer on a synthetic map played by Auto: the Timeline and Mixer
// tabs (and Shift+6), a track's fader and the number in its header on the timeline being the same
// value, one step to undo; the Master fader being off while the mix is normalised and back when it
// is not; the loudness of the whole mix being measured and shown ("Measuring…", then "Measured"
// with the gain), measured again by "Analyze now" and for another target, and being what a
// whole-video export has; the stem faders acting on the selected game sound clips (or all of the
// track's), saying "mixed" where they differ and keeping the differences with Alt, and the same
// levels in the inspector for one clip or several; the meters
// moving with the sound being played; and the mix an export writes not changing with a track
// soloed or with the listening volume. Screenshots go to test-results/e2e.
import type { ExportJob, ExportQueueItem } from '@ord/core';
import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import path from 'node:path';
import {
  exportEnd,
  mixedAudioHash,
  queuedJob,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { dragField } from './field-drag.ts';
import { waitForInspector } from './inspector.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { loudness } from './loudness.ts';
import { effectivePrefs } from './saved.ts';
import { openAutoStudio } from './studio-elements.ts';
import { markAt, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { saveShotsAtSizes } from './shots.ts';
import { stillBox } from './layout.ts';
import { quietFor } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 500;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** The job the studio queued for the whole video (the queue keeps it only while the item lasts). */
let studioJob: ExportJob | undefined;

const MIXER = '[data-studio="mixer"]';
const TAB = (view: 'timeline' | 'mixer') => `[data-tl-tab="${view}"]`;

/** A screenshot at the two window sizes the user has: 1920×1080 and 1280×720. */
async function shot(name: string): Promise<void> {
  await saveShotsAtSizes(page, name, {
    stable: ['.playback-stage canvas', '[data-studio="timeline"]'],
  });
}

/** The audio track that has the game sound, in the saved time line. */
function gameTrack(timeline: EditTimeline) {
  return timeline.audio.find((track) => track.clips.some((clip) => clip.kind === 'gameplayAudio'))!;
}

/** The game sound clips of the saved time line. */
function gameClips(timeline: EditTimeline): GameplayAudioClip[] {
  return gameTrack(timeline).clips.filter(
    (clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio',
  );
}

const track = (id: string) => `[data-mixer-track="${id}"]`;

/** The middle of the cap of the fader `name`. */
async function capOf(name: string): Promise<{ x: number; y: number }> {
  const box = await stillBox(page.locator(`[data-fader="${name}"] .mx-fader__cap`));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drags the cap of the fader `name` by `dy` pixels (up is negative), keeping `modifier` down. */
async function dragCap(name: string, dy: number, modifier?: 'Alt'): Promise<void> {
  const from = await capOf(name);
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + dy, { steps: 10 });
  await page.mouse.up();
  if (modifier) await page.keyboard.up(modifier);
}

/** Clicks the clip `id` on the timeline (Ctrl: adds it to the selection), near its start and below its fade handles. */
async function clickClip(id: string, additive = false): Promise<void> {
  await page.locator(`[data-clip="${id}"]`).click({
    position: { x: 30, y: 14 },
    modifiers: additive ? ['Control'] : [],
  });
}

/** Shows the tab `view` with its button. */
async function showTab(view: 'timeline' | 'mixer'): Promise<void> {
  await page.click(TAB(view));
  await page.waitForSelector(view === 'mixer' ? MIXER : '.tl-scroll', { state: 'visible' });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().audio.on === true);
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

afterEach(async () => {
  // A test that failed with a dialog open must not hold up the next.
  if (await page.isVisible('dialog[open]')) await page.keyboard.press('Escape');
});

describe('the Mixer tab', () => {
  it('replaces the timeline in its panel, with a strip for each audio track and the master', async () => {
    const timeline = await savedTimeline(page);
    expect(await page.getAttribute(TAB('timeline'), 'aria-selected')).toBe('true');
    expect(await page.isVisible(MIXER)).toBe(false);
    await showTab('mixer');
    expect(await page.isVisible('.tl-scroll')).toBe(false);
    expect(await page.getAttribute(TAB('mixer'), 'aria-selected')).toBe('true');
    for (const audio of timeline.audio) {
      expect(await page.locator(track(audio.id)).count()).toBe(1);
    }
    // The game sound's strip has the three stem faders; the others have none.
    const game = gameTrack(timeline);
    expect(await page.locator(`${track(game.id)} [data-stem]`).count()).toBe(3);
    expect(await page.locator('[data-stem]').count()).toBe(
      3 * timeline.audio.filter((a) => a.clips.some((c) => c.kind === 'gameplayAudio')).length,
    );
    expect(await page.isVisible('[data-mixer-master]')).toBe(true);
    // The tab is remembered with the panel sizes.
    expect(((await effectivePrefs(page)).studio as { mixer?: boolean }).mixer).toBe(true);
    await shot('mixer-normalized');
    await showTab('timeline');
    expect(await page.isVisible(MIXER)).toBe(false);
    expect(((await effectivePrefs(page)).studio as { mixer?: boolean }).mixer).toBe(false);
  });

  it('is switched to and from with Shift+6, while the timeline has the keyboard', async () => {
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Shift+Digit6');
    await page.waitForSelector(MIXER, { state: 'visible' });
    await page.keyboard.press('Shift+Digit6');
    await page.waitForSelector(MIXER, { state: 'hidden' });
    expect(await page.isVisible('.tl-scroll')).toBe(true);
  });
});

describe('a track’s fader', () => {
  it('sets the volume the track’s header shows, as one step that Ctrl+Z takes back', async () => {
    const timeline = await savedTimeline(page);
    const game = gameTrack(timeline);
    expect(game.volumeDb).toBe(0);
    await showTab('mixer');
    await dragCap(`track-${game.id}`, 60);
    const after = gameTrack(await savedWhen(page, (t) => gameTrack(t).volumeDb < -1));
    expect(after.volumeDb).toBeLessThan(-1);
    // The number box of the strip and the field in the track's header are the same value.
    expect(Number(await page.inputValue(`[data-field="mixer-track-${game.id}"]`))).toBeCloseTo(
      after.volumeDb,
      1,
    );
    await showTab('timeline');
    const header = await page.inputValue(
      `input[data-field="track-volume"][data-track="${game.id}"]`,
    );
    expect(Number(header)).toBeCloseTo(after.volumeDb, 1);
    // One drag, one step; a double-click puts the fader back to 0 dB.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
    await showTab('mixer');
    await dragCap(`track-${game.id}`, 60);
    await savedWhen(page, (t) => gameTrack(t).volumeDb < -1);
    await page.dblclick(`[data-fader="track-${game.id}"] .mx-fader__cap`);
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
    // Typing a level in the box works too.
    await page.fill(`[data-field="mixer-track-${game.id}"]`, '-6');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === -6);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
    // And so does dragging it sideways, as one step.
    const box = page.locator(`[data-field="mixer-track-${game.id}"]`);
    const drag = await dragField(page, box, [-20, -40, -60]);
    expect(drag.after).toBeLessThan(-1);
    await savedWhen(page, (t) => gameTrack(t).volumeDb === drag.after);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
  });

  it('mutes and solos from the strip, dimming the strips that are not soloed', async () => {
    const timeline = await savedTimeline(page);
    const game = gameTrack(timeline);
    const other = timeline.audio.find((a) => a.id !== game.id)!;
    await page.click(`${track(game.id)} [data-mixer-act="mute"]`);
    await savedWhen(page, (t) => gameTrack(t).muted);
    await page.click(`${track(game.id)} [data-mixer-act="mute"]`);
    await savedWhen(page, (t) => !gameTrack(t).muted);
    expect(await page.locator('[data-badge="solo"]').count()).toBe(0);
    await page.click(`${track(other.id)} [data-mixer-act="solo"]`);
    await page.waitForSelector('[data-badge="solo"]');
    expect(await page.textContent('[data-badge="solo"]')).toBe('SOLO · PREVIEW ONLY');
    expect(await page.locator(`${track(game.id)}.mx-strip--dim`).count()).toBe(1);
    expect(await page.locator(`${track(other.id)}.mx-strip--dim`).count()).toBe(0);
    // A solo is not part of the project.
    expect(JSON.stringify(await savedTimeline(page))).not.toContain('"solo"');
    await page.click(`${track(other.id)} [data-mixer-act="solo"]`);
    await page.waitForSelector('[data-badge="solo"]', { state: 'detached' });
  });
});

describe('the keys on the Mixer tab', () => {
  it('nudge a focused fader with the arrows without moving the playhead, as one step', async () => {
    await showTab('mixer');
    const game = gameTrack(await savedTimeline(page)).id;
    const timeBefore = await page.evaluate(() => window.__ordTestPreview!.snapshot().time);
    await page.locator(`[data-fader="track-${game}"]`).focus();
    await page.keyboard.press('ArrowDown');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === -0.5);
    await page.keyboard.press('ArrowUp');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
    // Two keys, two steps; the picture's time did not move (the arrows would step a frame).
    await page.keyboard.press('ArrowDown');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === -0.5);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === 0);
    expect(await page.evaluate(() => window.__ordTestPreview!.snapshot().time)).toBe(timeBefore);
  });

  it('leave the clips of the hidden timeline alone: Delete removes nothing', async () => {
    await showTab('timeline');
    const before = await savedTimeline(page);
    const clip = gameClips(before)[0]!;
    await clickClip(clip.id);
    await showTab('mixer');
    const count = (t: EditTimeline): number =>
      [...t.video, ...t.audio].reduce((sum, entry) => sum + entry.clips.length, 0);
    await page.keyboard.press('Delete');
    await quietFor(QUIET_MS);
    expect(count(await savedTimeline(page))).toBe(count(before));
    expect(await page.textContent('[data-studio="status-line"]')).toContain('Timeline tab');
    // Back on the Timeline tab the same key works.
    await showTab('timeline');
    await page.keyboard.press('Delete');
    await savedWhen(page, (t) => count(t) < count(before));
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => count(t) === count(before));
  });
});

describe('the master', () => {
  it('has its fader off while the mix is normalised, and back when it is not', async () => {
    await showTab('mixer');
    const note = '[data-mixer-note="master"]';
    expect((await savedTimeline(page)).master.normalize).toBe(true);
    expect(await page.getAttribute(note, 'data-tip')).toContain(
      'Normalization sets the final level',
    );
    await page.waitForSelector('[data-fader="master"][aria-disabled="true"]');
    expect(await page.locator('[data-field="mixer-master"]').isDisabled()).toBe(true);
    await dragCap('master', 60);
    expect((await savedTimeline(page)).master.volumeDb).toBe(0);
    await shot('mixer-master-off');
    // Turn normalization off: the fader works and its tip is gone.
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (t) => !t.master.normalize);
    await page.waitForSelector(`${note}:not([data-tip])`, { state: 'attached' });
    await page.waitForSelector('[data-fader="master"][aria-disabled="false"]');
    await dragCap('master', 60);
    const lowered = await savedWhen(page, (t) => t.master.volumeDb < -1);
    // Turning it on again keeps the value; the fader shows it, off.
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (t) => t.master.normalize);
    expect((await savedTimeline(page)).master.volumeDb).toBe(lowered.master.volumeDb);
    await page.waitForSelector('[data-fader="master"][aria-disabled="true"]');
    // The target is chosen from the menu or typed.
    await page.fill('[data-field="master-target"]', '-16');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => t.master.targetLufs === -16);
    // Four steps (normalization off, the volume, normalization on, the target) are taken back.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) => t.master.volumeDb === 0 && t.master.normalize && t.master.targetLufs === -14,
    );
  });
});

const RESULT = '[data-mixer="loudness-result"]';
const MEASURED =
  /^Measured (-?\d+\.\d) LUFS · ([+-]?\d+\.\d) dB(?: → -?\d+\.\d LUFS \(peak-limited\))?$/;

/** What the Loudness section says of the measure, once it says "Measured". */
async function measured(): Promise<{ lufs: number; gainDb: number }> {
  await page.waitForFunction(
    ([selector, source]) =>
      new RegExp(source!).test(document.querySelector(selector!)?.textContent ?? ''),
    [RESULT, MEASURED.source],
    { timeout: 120_000 },
  );
  const found = MEASURED.exec((await page.textContent(RESULT)) ?? '')!;
  return { lufs: Number(found[1]), gainDb: Number(found[2]) };
}

/** Records what the line says every time the Loudness section changes (it is drawn anew when the target changes). */
async function watchResult(): Promise<void> {
  await page.evaluate(
    ([section, result]) => {
      const seen: string[] = [];
      const node = document.querySelector(section!)!;
      new MutationObserver(() => {
        const text = document.querySelector(result!)?.textContent;
        if (text && text !== seen.at(-1)) seen.push(text);
      }).observe(node, { childList: true, characterData: true, subtree: true });
      (window as unknown as { __loudnessSeen: string[] }).__loudnessSeen = seen;
    },
    ['[data-mixer="loudness"]', RESULT],
  );
}

describe('the master’s loudness', () => {
  it('measures the whole mix and says what the export will do to it', async () => {
    await showTab('mixer');
    expect((await savedTimeline(page)).master).toMatchObject({ normalize: true, targetLufs: -14 });
    const first = await measured();
    expect(Number.isFinite(first.lufs)).toBe(true);
    // The gain takes the mix to the target, or less where the peak would go over the ceiling.
    expect(first.gainDb).toBeLessThanOrEqual(-14 - first.lufs + 0.06);
    expect(first.gainDb).toBeGreaterThan(-14 - first.lufs - 12);
    await shot('mixer-loudness-measured');
  });

  it('measures again at the click of Analyze now, saying Measuring… meanwhile', async () => {
    await showTab('mixer');
    const first = await measured();
    // What the line says, every time it changes.
    await watchResult();
    await page.click('[data-mixer="analyze"]');
    // It says Measuring… (with how far it is) and then the measure.
    await page.waitForFunction(
      (source) => {
        const seen = (window as unknown as { __loudnessSeen: string[] }).__loudnessSeen;
        return seen.length >= 2 && new RegExp(source).test(seen.at(-1)!);
      },
      MEASURED.source,
      { timeout: 120_000 },
    );
    const seen = await page.evaluate(
      () => (window as unknown as { __loudnessSeen: string[] }).__loudnessSeen,
    );
    expect(seen[0]).toBe('Measuring…');
    expect(seen.at(-1)).toMatch(MEASURED);
    // The same mix: the same loudness.
    expect(await measured()).toEqual(first);
    expect(await page.isDisabled('[data-mixer="analyze"]')).toBe(false);
  });

  it('works the gain out again at once for another target, without measuring, and has nothing to say while the mix is not normalised', async () => {
    await showTab('mixer');
    const before = await measured();
    console.info(`Measured ${before.lufs} LUFS, gain ${before.gainDb} dB for -14 LUFS`);
    const was = await page.textContent(RESULT);
    await watchResult();
    await page.fill('[data-field="master-target"]', '-24');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => t.master.targetLufs === -24);
    // The section is drawn for the new target with the gain worked out from the measure it has:
    // it never says Measuring… for a new target.
    await page.waitForFunction(
      ([source, was]) => {
        const seen = (window as unknown as { __loudnessSeen: string[] }).__loudnessSeen;
        return new RegExp(source!).test(seen.at(-1)!) && seen.at(-1) !== was;
      },
      [MEASURED.source, was],
      { timeout: 5000, polling: 50 },
    );
    const seen = await page.evaluate(
      () => (window as unknown as { __loudnessSeen: string[] }).__loudnessSeen,
    );
    expect(seen.some((line) => line.startsWith('Measuring'))).toBe(false);
    const lower = await measured();
    console.info(`Measured ${lower.lufs} LUFS, gain ${lower.gainDb} dB for -24 LUFS`);
    // The loudness of the mix is its own; the gain is the target's, never more than for -14.
    expect(lower.lufs).toBe(before.lufs);
    expect(lower.gainDb).toBeLessThanOrEqual(before.gainDb);
    expect(lower.gainDb).toBeCloseTo(-24 - lower.lufs, 0);
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (t) => !t.master.normalize);
    expect(await page.isVisible(RESULT)).toBe(false);
    expect(await page.isDisabled('[data-mixer="analyze"]')).toBe(true);
    await shot('mixer-loudness-off');
    // On again: the measure it has is used at once, nothing is measured.
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (t) => t.master.normalize);
    expect(await measured()).toEqual(lower);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => t.master.normalize && t.master.targetLufs === -14);
  });
});

describe('the stem faders', () => {
  /** The values of the game sound clips' Hitsounds stem. */
  const hits = (timeline: EditTimeline): number[] =>
    gameClips(timeline).map((clip) => clip.stems.hitsoundsDb);
  const HITS = '[data-stem-value="hitsoundsDb"]';
  const FIELD = 'input[data-field="clip-stem-hitsoundsDb"]';
  let ids: string[] = [];

  it('act on all of the track’s clips when none is selected', async () => {
    // Cut the game sound in two (the picture with it), so that there are clips to choose between.
    await showTab('timeline');
    const first = gameClips(await savedTimeline(page))[0]!;
    const at = first.start + 6000;
    const ruler = await stillBox(page.locator('[data-lane="ruler"]'));
    await page.mouse.click(await xOfTime(page, at), ruler.y + ruler.height / 2);
    await clickClip(first.id);
    await page.keyboard.press('Control+KeyK');
    await savedWhen(page, (t) => gameClips(t).length === 2);
    ids = gameClips(await savedTimeline(page)).map((clip) => clip.id);
    // The cut gave the second clip a copy of the first one's levels.
    expect(hits(await savedTimeline(page))).toEqual([0, 0]);
    await page.keyboard.press('Control+Shift+KeyA');
    await showTab('mixer');
    expect(await page.textContent('[data-stem-scope]')).toContain('all 2 clips on');
    await dragCap(`stem-${gameTrack(await savedTimeline(page)).id}-hitsoundsDb`, 50);
    const after = hits(await savedWhen(page, (t) => hits(t).every((db) => db < -1)));
    // Dragging sets every clip to the same level, each clip keeping a value of its own.
    expect(after[0]).toBe(after[1]);
    expect(await page.textContent(HITS)).not.toBe('mixed');
    expect(gameTrack(await savedTimeline(page))).not.toHaveProperty('stems');
    // The drag leaves the selection alone: still nothing selected, so still all of the clips.
    expect(await page.textContent('[data-stem-scope]')).toContain('all 2 clips on');
    await shot('mixer-stems-all');
    // One drag, one step, for both clips.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => hits(t).every((db) => db === 0));
  });

  it('act on the selected clips only, and say mixed where the clips differ', async () => {
    const game = gameTrack(await savedTimeline(page)).id;
    await showTab('timeline');
    await clickClip(ids[0]!);
    await clickClip(ids[1]!, true);
    await showTab('mixer');
    expect(await page.textContent('[data-stem-scope]')).toContain('2 selected clips');
    // Select the first alone and drag: the second keeps its value.
    await showTab('timeline');
    await page.keyboard.press('Control+Shift+KeyA');
    await clickClip(ids[0]!);
    await showTab('mixer');
    expect(await page.textContent('[data-stem-scope]')).toContain('1 selected clip (of 2 on');
    await dragCap(`stem-${game}-hitsoundsDb`, 50);
    const moved = await savedWhen(page, (t) => hits(t).some((db) => db < -1));
    const [a, b] = ids.map((id) => gameClips(moved).find((clip) => clip.id === id)!.stems);
    expect(a!.hitsoundsDb).toBeLessThan(-1);
    expect(b!.hitsoundsDb).toBe(0);
    // The selection is the same after the drag: the first clip alone.
    expect(await page.textContent('[data-stem-scope]')).toContain('1 selected clip (of 2 on');
    // With both selected the fader says mixed, and its cap is hollow with a bar for the range.
    await showTab('timeline');
    await clickClip(ids[1]!, true);
    await showTab('mixer');
    expect(await page.textContent(HITS)).toBe('mixed');
    expect(
      await page.locator(`[data-fader="stem-${game}-hitsoundsDb"].mx-fader--mixed`).count(),
    ).toBe(1);
    await shot('mixer-stems-mixed');
  });

  it('keep the differences between the clips with Alt, and set them all level without it', async () => {
    const game = gameTrack(await savedTimeline(page)).id;
    const before = hits(await savedTimeline(page));
    const gap = before[1]! - before[0]!;
    await dragCap(`stem-${game}-hitsoundsDb`, 30, 'Alt');
    const shifted = hits(await savedWhen(page, (t) => Math.abs(hits(t)[1]! - before[1]!) > 1));
    expect(shifted[1]! - shifted[0]!).toBeCloseTo(gap, 1);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => hits(t).every((db, i) => db === before[i]));
    // Without Alt every clip takes the level of the fader.
    await dragCap(`stem-${game}-hitsoundsDb`, 30);
    const level = hits(await savedWhen(page, (t) => hits(t)[0] === hits(t)[1]));
    expect(level[0]).toBe(level[1]);
    // A double-click on the stem puts them all at 0 dB.
    await page.dblclick(`[data-fader="stem-${game}-hitsoundsDb"] .mx-fader__cap`);
    await savedWhen(page, (t) => hits(t).every((db) => db === 0));
  });

  it('are off on a locked track, with the reason, and do not try to edit it', async () => {
    const game = gameTrack(await savedTimeline(page)).id;
    const before = hits(await savedTimeline(page));
    expect(
      await page.evaluate(
        (id) => window.__ordTestEdit!({ op: 'setTrack', track: id, patch: { locked: true } }),
        game,
      ),
    ).toBeNull();
    await showTab('mixer');
    const fader = `[data-fader="stem-${game}-hitsoundsDb"]`;
    await page.locator(`${fader}.mx-fader--off`).waitFor();
    expect(await page.getAttribute(`[data-stem="hitsoundsDb"]`, 'data-tip')).toContain('locked');
    await dragCap(`stem-${game}-hitsoundsDb`, 50);
    await page.dblclick(`${fader} .mx-fader__cap`);
    // Nothing changed, and there is no refusal in the status line.
    expect(hits(await savedTimeline(page))).toEqual(before);
    expect(await page.textContent('[data-studio="status-line"]')).not.toContain('is locked');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setTrack', track: id, patch: { locked: false } }),
      game,
    );
    await page.locator(`${fader}.mx-fader--off`).waitFor({ state: 'detached' });
  });

  it('are the clip’s own in the inspector: one clip, or several together with Mixed where they differ', async () => {
    await showTab('timeline');
    await page.keyboard.press('Control+Shift+KeyA');
    await clickClip(ids[1]!);
    const field = page.locator(FIELD);
    await field.waitFor({ state: 'visible' });
    await field.fill('-4');
    await page.keyboard.press('Enter');
    // Only the clip selected changes.
    expect(hits(await savedWhen(page, (t) => hits(t)[1] === -4))).toEqual([0, -4]);
    // Both selected: the row says Mixed and shows no value; the mixer says the same.
    await clickClip(ids[0]!, true);
    // The inspector is drawn on the frame after the selection changed; until then it shows one clip.
    await waitForInspector(page, ids);
    await field.waitFor({ state: 'visible' });
    expect(await field.inputValue()).toBe('');
    expect(await field.getAttribute('placeholder')).toBe('Mixed');
    await showTab('mixer');
    expect(await page.textContent(HITS)).toBe('mixed');
    await showTab('timeline');
    // A value typed is written to each clip selected, one step.
    await field.fill('-9');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => hits(t).every((db) => db === -9));
    expect(await field.getAttribute('placeholder')).not.toBe('Mixed');
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => hits(t)[0] === 0 && hits(t)[1] === -4);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => hits(t).every((db) => db === 0));
  });
});

describe('the export dialog’s loudness line', () => {
  it('links to the Master in the Mixer tab', async () => {
    await showTab('timeline');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    expect(await page.textContent('[data-export-loudness]')).toContain('Normalize to -14 LUFS');
    await page.click('[data-export-mixer-link]');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.waitForSelector(MIXER, { state: 'visible' });
    expect(await page.getAttribute(TAB('mixer'), 'aria-selected')).toBe('true');
  });
});

describe('the meters', () => {
  it('follow the sound being played and fall to zero when it stops', async () => {
    await showTab('mixer');
    const level = (name: string): Promise<number> =>
      page.evaluate(
        (selector) => Number(document.querySelector<HTMLElement>(selector)!.dataset.level),
        `[data-meter="${name}"]`,
      );
    expect(await level('master')).toBe(0);
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.waitForFunction(
      () =>
        Number(document.querySelector<HTMLElement>('[data-meter="master"]')!.dataset.level) > 0.02,
      undefined,
      { timeout: 30_000 },
    );
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await page.waitForFunction(
      () =>
        Number(document.querySelector<HTMLElement>('[data-meter="master"]')!.dataset.level) === 0,
      undefined,
      { timeout: 10_000 },
    );
  });
});

describeWithFfmpeg('what an export mixes', () => {
  const IN = 11_000;
  const OUT = 13_000;
  let timeline: EditTimeline;

  /** Exports In to Out (2 s, 720p, 30 fps) as `name`; resolves to the mixed sound's hash. */
  async function mixOf(name: string): Promise<string> {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', name);
    await page.click('[data-select="export-resolution"] .select__btn');
    await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    const item: ExportQueueItem = await exportEnd(page, queued.id);
    expect(item.error).toBeNull();
    return mixedAudioHash(page, item);
  }

  it('is the same with a track soloed, and with another listening volume', async () => {
    await showTab('timeline');
    timeline = await savedTimeline(page);
    await markAt(page, IN, 'KeyI');
    await markAt(page, OUT, 'KeyO');
    // A track is soloed from the mixer: the export mixes every track anyway.
    await showTab('mixer');
    const other = timeline.audio.find((a) => a.id !== gameTrack(timeline).id)!.id;
    await page.click(`${track(other)} [data-mixer-act="solo"]`);
    await page.waitForSelector('[data-badge="solo"]');
    const soloed = await mixOf('soloed');
    await page.click(`${track(other)} [data-mixer-act="solo"]`);
    await page.waitForSelector('[data-badge="solo"]', { state: 'detached' });
    const plain = await mixOf('plain');
    expect(soloed).toBe(plain);
    // The listening volume only changes what is heard.
    await page.locator('[data-studio="listen-volume"]').fill('30');
    expect(await mixOf('quiet')).toBe(plain);
    // The mix does change with the mixer's own faders: a quieter track is another sound.
    const game = gameTrack(timeline).id;
    await page.fill(`[data-field="mixer-track-${game}"]`, '-12');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => gameTrack(t).volumeDb === -12);
    expect(await mixOf('mixed-down')).not.toBe(plain);
    expect(render.errors).toEqual([]);
  }, 600_000);

  it('is as loud as the Loudness section said it would be', async () => {
    await showTab('mixer');
    const shown = await measured();
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', 'whole');
    await page.click('[data-select="export-resolution"] .select__btn');
    await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-segmented="export-range"] [data-value="whole"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    // The queue drops a job when its item ends: the next test needs this one.
    studioJob = structuredClone(queuedJob(queued));
    const item: ExportQueueItem = await exportEnd(page, queued.id);
    expect(item.error).toBeNull();
    const made = loudness(videoFile(path.join(launched.tempDir, 'videos'), item));
    console.info(`Section: ${shown.lufs} LUFS ${shown.gainDb} dB; file: ${made.lufs} LUFS`);
    // The mix measured for the preview, times the gain it showed, is the sound in the file (AAC moves it a little).
    expect(Math.abs(made.lufs - (shown.lufs + shown.gainDb))).toBeLessThan(0.5);
    expect(render.errors).toEqual([]);
  }, 600_000);

  it('mixes the same sound whether the job carries the loudness the preview measured or the export measures it', async () => {
    const queue = await invoke(page, 'export.queue', {});
    const item = queue.items.findLast((entry) => entry.fileName === 'whole.mp4')!;
    // The studio's own job carries what the preview measured, and the export took it.
    expect(studioJob!.loudness).toEqual({
      key: expect.stringMatching(/^[0-9a-f]{64}$/),
      lufs: expect.any(Number),
      peak: expect.any(Number),
    });
    const reused = await mixedAudioHash(page, item);
    // The same job without it: the export measures its own mix.
    const without = structuredClone(studioJob!);
    delete without.loudness;
    without.output.fileNameTemplate = 'whole-measured';
    const second = await invoke(page, 'export.enqueue', { job: without });
    const done: ExportQueueItem = await exportEnd(page, second.id);
    expect(done.error).toBeNull();
    expect(await mixedAudioHash(page, done)).toBe(reused);
    expect(render.errors).toEqual([]);
  }, 600_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
