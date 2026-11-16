// End-to-end check of the library's song preview: the switch in the top bar (on by default,
// F3 toggles it, remembered), the preview that plays the selected beatmap's song from its
// preview time and goes round (fade in, play, fade out, rest, again from the preview point) until
// another song is selected or the switch is turned off, and that opening the player stops it.
// The audio is muted (ORD_MUTE_AUDIO), so the tests read the audio elements the page makes
// (recorded by a script run before the page's own): their source, position, volume and whether
// they play. The fake library's songs are 3 s long with the preview point at 1 s.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { importFiles, launchApp, until } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import type { LaunchedApp } from './launch.ts';
import { effectivePrefs } from './saved.ts';
import { saveShot } from './shots.ts';

const SET_COUNT = 4;
/** The default volumes (50 % master, 80 % music) as a gain. */
const GAIN = 0.5 * 0.8;
const SWITCH = '#music-preview-switch';

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;

/** What a recorded audio element is doing. */
interface AudioState {
  src: string;
  paused: boolean;
  currentTime: number;
  volume: number;
}

/** Every audio element the page played, oldest first. */
function audios(): Promise<AudioState[]> {
  return page.evaluate(() =>
    (window as unknown as { __audios: HTMLAudioElement[] }).__audios.map((audio) => ({
      src: audio.getAttribute('src') ?? '',
      paused: audio.paused,
      currentTime: audio.currentTime,
      volume: audio.volume,
    })),
  );
}

/** The one that sounds now (not paused, with a source), if any. */
async function sounding(): Promise<AudioState | undefined> {
  return (await audios()).find((audio) => audio.src !== '' && !audio.paused);
}

/** Waits until the song of the set `setId` sounds. */
const soundsSong = (setId: string): Promise<Snapshot> =>
  waitFor((shot) =>
    shot.audios.some(
      (audio) =>
        audio.src !== '' &&
        !audio.paused &&
        decodeURIComponent(audio.src).includes(setId.replace(/^[a-z]+:/, '')),
    ),
  );

const phase = (): Promise<string | null> => page.getAttribute(SWITCH, 'data-phase');

/**
 * What the preview shows now, read in one go: the phase and round on the switch and the state of
 * every audio element the page played. The tests ask from here rather than letting the page
 * wake them: a page without a visible window (the virtual display) is throttled, which would
 * make the 0.7 s rest between rounds easy to miss.
 */
interface Snapshot {
  phase: string | null;
  round: string | null;
  audios: AudioState[];
}

function snapshot(): Promise<Snapshot> {
  return page.evaluate((selector) => {
    const bar = document.querySelector<HTMLElement>(selector)!;
    const played = (window as unknown as { __audios: HTMLAudioElement[] }).__audios;
    return {
      phase: bar.dataset.phase ?? null,
      round: bar.dataset.round ?? null,
      audios: played.map((audio) => ({
        src: audio.getAttribute('src') ?? '',
        paused: audio.paused,
        currentTime: audio.currentTime,
        volume: audio.volume,
      })),
    };
  }, SWITCH);
}

/** Looks every 25 ms until `check` takes the snapshot; returns that snapshot. */
const waitFor = (check: (shot: Snapshot) => boolean, timeoutMs = 25_000): Promise<Snapshot> =>
  until(snapshot, check, { timeoutMs, intervalMs: 25 });

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 600;

const waitForPhase = (expected: string) => waitFor((shot) => shot.phase === expected);

/** Selects the set at `index` of the list (the list is sorted by title). */
async function selectSet(index: number): Promise<string> {
  const item = page.locator('#beatmap-sets [data-set-id]').nth(index);
  const id = (await item.getAttribute('data-set-id'))!;
  await item.click();
  await page.waitForSelector(`#beatmap-sets [data-set-id="${id}"][aria-selected="true"]`);
  return id;
}

beforeAll(async () => {
  launched = await launchApp(async ({ tempDir }) => {
    library = await makeFakeLibrary(path.join(tempDir, 'picked'), SET_COUNT);
  });
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
  // Records the audio elements as they start playing.
  await page.addInitScript(() => {
    const played: HTMLMediaElement[] = [];
    (window as unknown as { __audios: HTMLMediaElement[] }).__audios = played;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!played.includes(this)) played.push(this);
      return play.call(this);
    };
  });
  await page.reload();
  const result = await importFiles(
    page,
    library.sets.map((set) => set.archive),
  );
  expect(result.ok).toBe(true);
  await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`, { timeout: 60_000 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the song preview', () => {
  it('has its switch in the top bar, on by default, and no Preview button in the panel', async () => {
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('true');
    expect(await page.textContent(SWITCH)).toContain('Music preview');
    // The key is in the tooltip, not drawn on the switch.
    expect(await page.textContent(SWITCH)).not.toContain('F3');
    expect(await page.getAttribute(SWITCH, 'data-tip')).toContain('(F3)');
    expect(await page.locator(`${SWITCH} .kbd`).count()).toBe(0);
    expect(await page.locator('#detail [data-action="preview"]').count()).toBe(0);
    expect(await page.locator('#detail .preview').count()).toBe(0);
  });

  it('plays the selected beatmap’s song from its preview time, fading in', async () => {
    const id = await selectSet(0);
    await waitForPhase('fade-in');
    await waitForPhase('playing');
    const now = await sounding();
    expect(now).toBeDefined();
    expect(decodeURIComponent(now!.src)).toContain(id.replace(/^[a-z]+:/, ''));
    // From 1 s, where the beatmap puts its preview, and at master x music.
    expect(now!.currentTime).toBeGreaterThanOrEqual(1);
    expect(now!.currentTime).toBeLessThan(2.9);
    expect(now!.volume).toBeCloseTo(GAIN, 2);
    await saveShot(page, 'library-preview-playing.png');
  });

  it('fades out, rests, and starts again from the preview point', async () => {
    // The 3 s song has ended long before the fade-out: the fade is of the volume only.
    const fading = await waitForPhase('fade-out');
    // (It began when the import selected the first beatmap, so the round is not the first.)
    const round = Number(fading.round);
    const rest = await waitFor((shot) => shot.phase === 'gap');
    expect(rest.round).toBe(String(round));
    expect(rest.audios.every((audio) => audio.paused || audio.src === '')).toBe(true);
    expect(rest.audios.find((audio) => audio.src !== '')!.volume).toBe(0);
    // The next round, in 0.7 s: back at 1 s, quiet, and playing.
    const again = await waitForPhase('fade-in');
    expect(again.round).toBe(String(round + 1));
    const playing = again.audios.find((audio) => audio.src !== '' && !audio.paused);
    expect(playing).toBeDefined();
    expect(playing!.currentTime).toBeGreaterThanOrEqual(1);
    expect(playing!.currentTime).toBeLessThan(1.8);
    expect(playing!.volume).toBeLessThan(GAIN);
    await waitForPhase('playing');
  });

  it('changes to the song of another selected beatmap, and lets go of the first', async () => {
    const before = (await audios()).length;
    const second = await selectSet(1);
    const started = await waitForPhase('fade-in');
    expect(started.round).toBe('1');
    const all = await audios();
    expect(all.length).toBe(before + 1);
    // The first stream is closed (no source), only the new one sounds.
    expect(all.slice(0, before).every((audio) => audio.src === '' || audio.paused)).toBe(true);
    const now = await sounding();
    expect(decodeURIComponent(now!.src)).toContain(second.replace(/^[a-z]+:/, ''));
  });

  it('turns off with F3 and on again, remembering the choice', async () => {
    await page.keyboard.press('F3');
    await page.waitForSelector(`${SWITCH}[aria-checked="false"]`);
    expect(await phase()).toBeNull();
    expect(await sounding()).toBeUndefined();
    await saveShot(page, 'library-preview-off.png');
    // Selecting plays nothing while it is off.
    const count = (await audios()).length;
    await selectSet(2);
    await page.waitForTimeout(QUIET_MS);
    expect((await audios()).length).toBe(count);
    expect(
      ((await effectivePrefs(page)).songSelect as { musicPreview: boolean }).musicPreview,
    ).toBe(false);
    // Off stays off after a restart of the screen.
    await page.reload();
    await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`);
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    await page.waitForTimeout(QUIET_MS);
    expect(await phase()).toBeNull();
    // On with the switch itself: the selected beatmap plays.
    await page.click(SWITCH);
    await page.waitForSelector(`${SWITCH}[aria-checked="true"]`);
    await waitForPhase('fade-in');
    expect(
      ((await effectivePrefs(page)).songSelect as { musicPreview: boolean }).musicPreview,
    ).toBe(true);
  });

  it('works from the search box', async () => {
    await page.focus('#library-search');
    await page.keyboard.press('F3');
    await page.waitForSelector(`${SWITCH}[aria-checked="false"]`);
    await page.keyboard.press('F3');
    await page.waitForSelector(`${SWITCH}[aria-checked="true"]`);
    await waitForPhase('fade-in');
  });

  it('plays the beatmap of the selected replay on the replays tab, and keeps going for the same song', async () => {
    const result = await importFiles(page, [...library.replays]);
    expect(result.ok).toBe(true);
    // The sets with replays are the first and the fourth; the replay rows name their beatmap.
    const [first, other] = [library.sets[0]!.title, library.sets[3]!.title];
    await page.click('[data-tab="beatmaps"]');
    const idOf = async (title: string): Promise<string> =>
      (await page
        .locator('#beatmap-sets [data-set-id]', { hasText: title })
        .getAttribute('data-set-id'))!;
    const [firstId, otherId] = [await idOf(first), await idOf(other)];
    await page.click(`#beatmap-sets [data-set-id="${firstId}"]`);
    await waitForPhase('playing');
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table [data-replay]');
    // A replay of the first beatmap: its song plays (the tab's own first selection may differ).
    const ofFirst = page.locator('#replay-table [data-replay]', { hasText: first });
    await ofFirst.nth(0).click();
    await soundsSong(firstId);
    // The other replay of the same beatmap: the song goes on, no new stream.
    const before = (await audios()).length;
    await ofFirst.nth(1).click();
    await page.waitForTimeout(QUIET_MS);
    expect((await audios()).length).toBe(before);
    expect(decodeURIComponent((await sounding())!.src)).toContain(firstId.replace(/^[a-z]+:/, ''));
    // A replay of another beatmap: its song plays, the first is let go.
    await page.locator('#replay-table [data-replay]', { hasText: other }).first().click();
    await soundsSong(otherId);
    expect((await audios()).length).toBeGreaterThan(before);
    await page.click('[data-tab="beatmaps"]');
    // Back where the next tests expect to be: the third set selected.
    await selectSet(2);
    await waitForPhase('fade-in');
  });

  it('plays the song the arrow keys land on, once', async () => {
    const selected = await page.getAttribute('#beatmap-sets [aria-selected="true"]', 'data-set-id');
    const before = (await audios()).length;
    // Two sets back with the key quickly pressed: the set between is only passed (that no stream
    // is opened for it is checked by the player's own tests; a stream closed before it plays
    // leaves nothing to see here).
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const landed = await page.getAttribute('#beatmap-sets [aria-selected="true"]', 'data-set-id');
    expect(landed).not.toBe(selected);
    await waitFor((shot) => shot.audios.length > before);
    await page.waitForTimeout(QUIET_MS);
    const all = await audios();
    expect(all).toHaveLength(before + 1);
    expect(decodeURIComponent(all.at(-1)!.src)).toContain(landed!.replace(/^[a-z]+:/, ''));
  });

  it('turns over once for an F3 held down', async () => {
    // The first press, then the auto-repeats of a held key.
    await page.keyboard.down('F3');
    await page.keyboard.down('F3');
    await page.keyboard.up('F3');
    await page.waitForSelector(`${SWITCH}[aria-checked="false"]`);
    // The auto-repeats must not have turned it on again.
    await page.waitForTimeout(QUIET_MS);
    expect(await page.getAttribute(SWITCH, 'aria-checked')).toBe('false');
    await page.keyboard.press('F3');
    await page.waitForSelector(`${SWITCH}[aria-checked="true"]`);
    await waitForPhase('fade-in');
  });

  it('stops when the player opens, and plays again back in the library', async () => {
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await sounding()).toBeUndefined();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]', { state: 'attached' });
    await waitForPhase('fade-in');
    await waitForPhase('playing');
  });

  it('shows the switch at both sizes', async () => {
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      await waitForStableLayout(page, [SWITCH]);
      const box = await page.locator(SWITCH).boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      // The search box keeps room to type in.
      expect((await page.locator('#library-search').boundingBox())!.width).toBeGreaterThan(120);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await saveShot(page, `library-preview-${width}.png`);
    }
    await page.keyboard.press('F3');
    for (const width of [1920, 1280]) {
      await page.setViewportSize({ width, height: width === 1920 ? 1080 : 720 });
      await waitForStableLayout(page, [SWITCH]);
      await saveShot(page, `library-preview-off-${width}.png`);
    }
  });
});
