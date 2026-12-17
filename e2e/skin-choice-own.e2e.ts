// End-to-end check that every clip that draws or plays with a skin keeps its own, on a play cut by
// the default time line: a skin element has `Skin` and `Ignore beatmap skin`, a game sound clip has
// `Skin`, a failure effect has the Skin & gameplay section; a change in one clip's Inspector is
// stored on that clip alone; a selection of several kinds of clip has one `Skin` row that writes
// the clips that have a skin and nothing else; and the Skin menu of the top bar writes every clip
// that has a skin, and the mod icons that already use one, as one step.
import { clipSkinOf, elementClipsOf, playfieldClipsOf, skinClipsOf } from '@ord/core/edit';
import type { AnyClip, EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chooseClipSkin, waitForInspector } from './inspector.ts';
import type { LaunchedApp } from './launch.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { clickClip } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

const MENU = '[data-select="player-skin"]';

const clipsOf = (timeline: EditTimeline): AnyClip[] =>
  [...timeline.video, ...timeline.audio].flatMap((track) => track.clips as AnyClip[]);

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The saved time line now. */
const timelineNow = async (): Promise<EditTimeline> => (await savedProject(page)).project.timeline;

/** A clip of the saved time line, by id. */
const clipNow = async (id: string): Promise<AnyClip> =>
  clipsOf(await timelineNow()).find((clip) => clip.id === id)!;

/** The skin elements of the saved time line (clips that draw the skin's images). */
const skinElements = async (): Promise<ElementClip[]> =>
  skinClipsOf(await timelineNow()).filter((clip): clip is ElementClip => clip.kind === 'element');

/** The game sound clips of the saved time line. */
const gameSounds = async () =>
  (await timelineNow()).audio.flatMap((track) =>
    track.clips.filter((clip) => clip.kind === 'gameplayAudio'),
  );

/** Applies `edit` to the open project. */
async function edit(change: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** Undoes the last step of the studio's history. */
async function undo(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+KeyZ');
}

/** The skin id of a skin clip, as stored. */
const skinIdOf = (clip: AnyClip): string | undefined => clipSkinOf(clip as never)?.skinId;

describe('the Inspector of a skin element', () => {
  it('has Skin and Ignore beatmap skin, which change that clip alone', async () => {
    const [element, other] = await skinElements();
    expect(element).toBeDefined();
    expect(other).toBeDefined();
    const before = JSON.stringify(other);
    const playfield = JSON.stringify(playfieldClipsOf(await timelineNow()));
    const sounds = JSON.stringify(await gameSounds());
    await clickClip(page, element!.id);
    await waitForInspector(page, [element!.id]);
    expect(await page.locator('[data-prop="skin"]').count()).toBe(1);
    expect(await page.locator('[data-prop="skin:ignoreBeatmapSkin"]').count()).toBe(1);

    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(
      page,
      (saved) =>
        elementClipsOf(saved.project.timeline).find((clip) => clip.id === element!.id)?.skinId ===
        'builtin:flat',
    );
    await page.click('[data-switch="clip-ignoreBeatmapSkin"]');
    await savedProjectWhen(
      page,
      (saved) =>
        elementClipsOf(saved.project.timeline).find((clip) => clip.id === element!.id)
          ?.ignoreBeatmapSkin === false,
    );
    // Nothing else changed: the other skin element, the gameplay clip, the game sound.
    expect(JSON.stringify(await clipNow(other!.id))).toBe(before);
    expect(JSON.stringify(playfieldClipsOf(await timelineNow()))).toBe(playfield);
    expect(JSON.stringify(await gameSounds())).toBe(sounds);
    await undo();
    await undo();
    await savedProjectWhen(
      page,
      (saved) =>
        elementClipsOf(saved.project.timeline).find((clip) => clip.id === element!.id)?.skinId ===
        element!.skinId,
    );
  });
});

describe('the Inspector of a game sound clip', () => {
  it('has a Skin of its own, which changes that clip alone', async () => {
    const [sound] = await gameSounds();
    expect(sound).toBeDefined();
    const playfield = JSON.stringify(playfieldClipsOf(await timelineNow()));
    // Alt-click selects the clip alone (a click selects its whole link; see the link's test).
    await clickClip(page, sound!.id);
    await page
      .locator(`[data-clip="${sound!.id}"]`)
      .first()
      .click({ modifiers: ['Alt'] });
    await waitForInspector(page, [sound!.id]);
    expect(await page.locator('[data-prop="skin"]').count()).toBe(1);
    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(page, (saved) =>
      clipsOf(saved.project.timeline).some(
        (clip) => clip.id === sound!.id && skinIdOf(clip) === 'builtin:flat',
      ),
    );
    expect(JSON.stringify(playfieldClipsOf(await timelineNow()))).toBe(playfield);
    await undo();
    await savedProjectWhen(page, (saved) =>
      clipsOf(saved.project.timeline).some(
        (clip) => clip.id === sound!.id && skinIdOf(clip) === skinIdOf(sound!),
      ),
    );
  });
});

describe('the Inspector of a failure effect', () => {
  // This failure effect is added by hand, so it is no link's member; a failed play's own failure
  // effect is linked to its sound, and a gameplay clip's link does not include it (unit tests).
  it('has the Skin & gameplay section, which changes that clip alone', async () => {
    const timeline = await timelineNow();
    await edit({ op: 'addTrack', kind: 'video', index: timeline.video.length, group: null });
    const track = (await timelineNow()).video.at(-1)!;
    await edit({
      op: 'addClip',
      track: track.id,
      clip: {
        kind: 'fail',
        start: 4000,
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        style: 'classic',
        duration: 1500,
        theme: elementClipsOf(timeline)[0]!.theme,
        transform: {
          rect: null,
          position: { value: [0, 0], keys: [] },
          scale: { value: 1, keys: [] },
          rotation: { value: 0, keys: [] },
          opacity: { value: 1, keys: [] },
          crop: { value: [0, 0, 0, 0], keys: [] },
        },
        look: playfieldClipsOf(timeline)[0]!.look,
      },
    });
    const fail = clipsOf(await timelineNow()).find((clip) => clip.kind === 'fail')!;
    const playfield = JSON.stringify(playfieldClipsOf(await timelineNow()));
    await clickClip(page, fail.id);
    await waitForInspector(page, [fail.id]);
    expect(await page.locator('[data-studio="skin-section"]').count()).toBe(1);
    expect(await page.locator('[data-prop="playfield:skinId"]').count()).toBe(1);
    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(page, (saved) =>
      clipsOf(saved.project.timeline).some(
        (clip) => clip.id === fail.id && skinIdOf(clip) === 'builtin:flat',
      ),
    );
    expect(JSON.stringify(playfieldClipsOf(await timelineNow()))).toBe(playfield);
  });
});

describe('the gameplay clip’s link', () => {
  it('takes the skin chosen on its gameplay clip, and the gameplay clip alone with Alt', async () => {
    const timeline = await timelineNow();
    const [playfield] = playfieldClipsOf(timeline);
    const link = timeline.links.find((entry) => entry.clips.includes(playfield!.id));
    expect(link, 'the gameplay clip is linked to its game sound').toBeDefined();
    const elements = JSON.stringify(await skinElements());
    await clickClip(page, playfield!.id);
    await waitForInspector(page, link!.clips);
    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(page, (saved) =>
      link!.clips.every((id) =>
        clipsOf(saved.project.timeline).some(
          (clip) => clip.id === id && skinIdOf(clip) === 'builtin:flat',
        ),
      ),
    );
    // The skin elements and a failure effect are not in the link: they stay.
    expect(JSON.stringify(await skinElements())).toBe(elements);
    await undo();
    await savedProjectWhen(page, (saved) =>
      link!.clips.every((id) =>
        clipsOf(saved.project.timeline).some(
          (clip) => clip.id === id && skinIdOf(clip) === 'builtin:clean',
        ),
      ),
    );
    // Alt selects the gameplay clip alone: only its skin changes.
    await page
      .locator(`[data-clip="${playfield!.id}"]`)
      .first()
      .click({ modifiers: ['Alt'] });
    await waitForInspector(page, [playfield!.id]);
    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every((clip) => clip.look.skinId === 'builtin:flat'),
    );
    for (const id of link!.clips.filter((entry) => entry !== playfield!.id)) {
      expect(skinIdOf(await clipNow(id))).toBe('builtin:clean');
    }
    await undo();
  });
});

describe('a selection of several kinds of clip', () => {
  it('has one Skin row that writes the clips that have a skin and no other clip', async () => {
    const timeline = await timelineNow();
    const [element] = await skinElements();
    const plain = elementClipsOf(timeline).find((clip) => clip.styleId === 'builtin:pp.classic')!;
    const [sound] = await gameSounds();
    const [playfield] = playfieldClipsOf(timeline);
    const plainBefore = JSON.stringify(plain);
    // Opens the folders of the clips (a clip is reached once its folder is open).
    for (const id of [plain.id, sound!.id, playfield!.id]) await clickClip(page, id);
    await clickClip(page, element!.id);
    // The game sound clip is linked to the gameplay clip: selecting one selects the other.
    for (const id of [plain.id, playfield!.id]) {
      await page
        .locator(`[data-clip="${id}"]`)
        .first()
        .click({ modifiers: ['Control'] });
    }
    await waitForInspector(page, [element!.id, plain.id, sound!.id, playfield!.id]).catch(
      async (error: unknown) => {
        const shown = await page.evaluate(() => ({
          shows: document.querySelector('[data-studio="inspector"]')?.getAttribute('data-shows'),
          stale: document.querySelector('[data-studio="inspector"]')?.hasAttribute('data-stale'),
        }));
        throw new Error(
          `${JSON.stringify(shown)} wanted ${[element!.id, plain.id, sound!.id, playfield!.id].join()}`,
          {
            cause: error,
          },
        );
      },
    );
    expect(await page.locator('[data-prop="skin"]').count()).toBe(1);
    await chooseClipSkin(page, 'builtin:flat');
    await savedProjectWhen(page, (saved) =>
      [element!.id, sound!.id, playfield!.id].every((id) =>
        clipsOf(saved.project.timeline).some(
          (clip) => clip.id === id && skinIdOf(clip) === 'builtin:flat',
        ),
      ),
    );
    expect(JSON.stringify(await clipNow(plain.id))).toBe(plainBefore);
    await undo();
  });
});

describe('the Skin menu of the top bar', () => {
  it('writes every clip that has a skin and the mod icons that use one, in one step', async () => {
    const timeline = await timelineNow();
    const boards = elementClipsOf(timeline).filter((clip) => clip.type === 'leaderboard');
    const board = boards[0]!;
    // The leaderboard in the Arc look draws mod icons: one clip on a skin's, text badges otherwise.
    await edit({ op: 'setLook', clips: [board.id], styleId: 'builtin:leaderboard.arc' });
    await edit({ op: 'setModIcons', clips: [board.id], skinId: 'builtin:clean' });
    await edit({ op: 'addElement', type: 'leaderboard', at: 1000 });
    const second = elementClipsOf(await timelineNow()).find(
      (clip) => clip.type === 'leaderboard' && clip.id !== board.id,
    )!;
    await edit({ op: 'setLook', clips: [second.id], styleId: 'builtin:leaderboard.arc' });
    const secondBefore = JSON.stringify(await clipNow(second.id));
    const before = await timelineNow();

    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:flat"]`);
    await savedProjectWhen(page, (saved) =>
      skinClipsOf(saved.project.timeline).every((clip) => skinIdOf(clip) === 'builtin:flat'),
    );
    const after = await timelineNow();
    expect(skinClipsOf(after).length).toBeGreaterThan(3);
    // The leaderboard on a skin's mod icons takes it; the one on text badges stays.
    expect(((await clipNow(board.id)) as ElementClip).skinId).toBe('builtin:flat');
    expect(JSON.stringify(await clipNow(second.id))).toBe(secondBefore);
    // One step: one undo gives everything back.
    await undo();
    await savedProjectWhen(
      page,
      (saved) => JSON.stringify(saved.project.timeline) === JSON.stringify(before),
    );
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
