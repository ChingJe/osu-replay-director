/**
 * What the Skin rows of the Inspector show and write, built on a stand-in document: the `Skin`
 * row of a gameplay clip, a failure effect, a game sound clip and a skin element, and the
 * `Ignore beatmap skin` switch of a gameplay clip and of a skin element. In the panel of a clip
 * whose link is selected whole the rows stand for the clips of the link (a locked one is left
 * out): `Mixed` where those differ, and a change is written to each of them, one step.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clipSkinOf,
  linkOf,
  playfieldClipsOf,
  primaryPlayfieldLook,
  skinClipsOf,
} from '@ord/core/edit';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  GameplayAudioClip,
  VideoClip,
} from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

/** The skin pickers made, newest last: what each shows and what choosing a skin does. */
const pickers = vi.hoisted(
  () => [] as { value: string | null; element: unknown; onChange(skin: string): void }[],
);
vi.mock('../src/ui/select.ts', () => ({
  Select: class {
    readonly element: unknown;
    constructor(config: { value: string | null; onChange(skin: string): void }) {
      this.element = document.createElement('div');
      pickers.push({ value: config.value, element: this.element, onChange: config.onChange });
    }
    setOptions(): void {}
    setValue(): void {}
  },
}));
vi.mock('../src/ui/slider.ts', () => ({ slider: () => document.createElement('div') }));
vi.mock('../src/ipc.ts', () => ({ call: () => Promise.resolve([]) }));

const { elementSkinRows, gameSoundSkinRow, skinRows } =
  await import('../src/studio/panel/skin-rows.ts');

beforeEach(() => {
  installFakeDom();
  pickers.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const CLEAN = 'builtin:clean';
const NEON = 'imported:neon';

const clipsOf = (timeline: EditTimeline): (AudioClip | VideoClip)[] => [
  ...timeline.video.flatMap((track) => track.clips),
  ...timeline.audio.flatMap((track) => track.clips),
];
const skinOf = (state: StudioState, id: string) =>
  clipSkinOf(
    clipsOf(state.timeline).find((clip) => clip.id === id)!,
    'horizontal',
  );

/** A studio over the project with every kind of skin clip, whose play failed. */
function studio() {
  const state = newState(wholeProject(), FAILED);
  const [playfield] = playfieldClipsOf(state.timeline);
  const sound = clipsOf(state.timeline).find(
    (clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio',
  )!;
  const link = linkOf(state.timeline, playfield!.id)!;
  return { state, playfield: playfield!, sound, link };
}

/** The context of the panel of `state`, which the rows read nothing else of. */
const contextOf = (state: StudioState): PanelContext =>
  ({ state, seed: { look: primaryPlayfieldLook(state.timeline) } }) as unknown as PanelContext;

/** The skin picker built last, and the row it is in. */
const lastPicker = () => pickers.at(-1)!;
const switchIn = (rows: unknown[], name: string): FakeElement =>
  allOf(rows[0] as FakeElement, 'button')
    .concat(...rows.slice(1).map((row) => allOf(row as FakeElement, 'button')))
    .find((button) => button.getAttribute('data-switch') === name)!;
const rowOf = (rows: unknown[], prop: string): FakeElement =>
  (rows as FakeElement[])
    .flatMap((row) => allOf(row, '.studio-row'))
    .find((row) => row.getAttribute('data-prop') === prop)!;

/** `timeline` with the audio track of the game sound locked. */
function lockSounds(timeline: EditTimeline): EditTimeline {
  return {
    ...timeline,
    audio: timeline.audio.map((track) =>
      track.clips.some((clip) => clip.kind === 'gameplayAudio')
        ? { ...track, locked: true }
        : track,
    ),
  };
}

describe('the Skin row of a gameplay clip whose link is selected', () => {
  it('shows the skin the link shares, and Mixed when its clips differ', () => {
    const { state, playfield, sound, link } = studio();
    state.select({ clips: [...link.clips] });
    skinRows(contextOf(state), [playfield]);
    expect(lastPicker().value).toBe(CLEAN);
    expect(state.edit({ op: 'setClipSkin', clips: [sound.id], skinId: NEON }).ok).toBe(true);
    state.select({ clips: [...link.clips] });
    const rows = skinRows(contextOf(state), [playfield]);
    expect(lastPicker().value).toBeNull();
    expect(rowOf(rows, 'playfield:skinId').dataset.mixed).toBe('true');
    // The clip alone (Alt-click) still shows its own skin.
    state.select({ clips: [playfield.id] });
    skinRows(contextOf(state), [playfield]);
    expect(lastPicker().value).toBe(CLEAN);
  });

  it('writes the skin to the gameplay clip and its game sound, as one step, and no other clip', () => {
    const { state, playfield, sound, link } = studio();
    const before = clipsOf(state.timeline);
    state.select({ clips: [...link.clips] });
    skinRows(contextOf(state), [playfield]);
    lastPicker().onChange(NEON);
    for (const id of link.clips) expect(skinOf(state, id)?.skinId).toBe(NEON);
    expect(skinOf(state, sound.id)?.skinId).toBe(NEON);
    for (const clip of skinClipsOf(state.timeline)) {
      if (!link.clips.includes(clip.id)) {
        expect(clip, `${clip.kind} ${clip.id}`).toEqual(before.find((c) => c.id === clip.id));
      }
    }
    state.undo();
    expect(clipsOf(state.timeline)).toEqual(before);
  });

  it('leaves a game sound clip on a locked track out of the link it writes and shows', () => {
    const { state, playfield, sound, link } = studio();
    const locked = newState({ ...wholeProject(), timeline: lockSounds(state.timeline) }, FAILED);
    locked.select({ clips: [...link.clips] });
    skinRows(contextOf(locked), [playfield]);
    lastPicker().onChange(NEON);
    expect(skinOf(locked, playfield.id)?.skinId).toBe(NEON);
    expect(skinOf(locked, sound.id)?.skinId).toBe(CLEAN);
    // The locked clip's own skin is not part of what the row shows.
    locked.select({ clips: [...link.clips] });
    skinRows(contextOf(locked), [playfield]);
    expect(lastPicker().value).toBe(NEON);
  });
});

describe('the Skin row of a game sound clip whose link is selected', () => {
  it('shows Mixed when the clips of the link differ', () => {
    const { state, playfield, sound, link } = studio();
    expect(state.edit({ op: 'setClipSkin', clips: [playfield.id], skinId: NEON }).ok).toBe(true);
    state.select({ clips: [...link.clips] });
    const row = gameSoundSkinRow(contextOf(state), [sound]);
    expect(lastPicker().value).toBeNull();
    expect(row.dataset.mixed).toBe('true');
  });

  it('writes the skin to its gameplay clip too', () => {
    const { state, playfield, sound, link } = studio();
    state.select({ clips: [...link.clips] });
    gameSoundSkinRow(contextOf(state), [sound]);
    expect(lastPicker().value).toBe(CLEAN);
    lastPicker().onChange(NEON);
    expect(skinOf(state, sound.id)?.skinId).toBe(NEON);
    expect(skinOf(state, playfield.id)?.skinId).toBe(NEON);
  });

  it('writes only itself when it is selected alone', () => {
    const { state, playfield, sound } = studio();
    state.select({ clips: [sound.id] });
    gameSoundSkinRow(contextOf(state), [sound]);
    lastPicker().onChange(NEON);
    expect(skinOf(state, sound.id)?.skinId).toBe(NEON);
    expect(skinOf(state, playfield.id)?.skinId).toBe(CLEAN);
  });
});

describe('the Ignore beatmap skin switch of a gameplay clip', () => {
  /** The project with one link of a gameplay clip, a failure effect and a skin element. */
  function linked() {
    const made = studio();
    const element = skinClipsOf(made.state.timeline).find(
      (clip): clip is ElementClip => clip.kind === 'element',
    )!;
    const fail = clipsOf(made.state.timeline).find((clip) => clip.kind === 'fail')!;
    expect(
      made.state.edit({ op: 'link', clips: [made.playfield.id, fail.id, element.id] }).ok,
    ).toBe(true);
    return { ...made, element, fail, group: linkOf(made.state.timeline, made.playfield.id)! };
  }

  it('follows the link: one click writes it to the clips of the link that have the switch, and only it', () => {
    const { state, playfield, sound, element, fail, group } = linked();
    const before = clipsOf(state.timeline);
    state.select({ clips: [...group.clips] });
    const rows = skinRows(contextOf(state), [playfield]);
    const button = switchIn(rows, 'clip-ignoreBeatmapSkin');
    expect(button.getAttribute('aria-checked')).toBe('true');
    button.click();
    for (const id of [playfield.id, fail.id, element.id]) {
      expect(skinOf(state, id)?.ignoreBeatmapSkin, id).toBe(false);
      expect(skinOf(state, id)?.skinId, id).toBe(
        clipSkinOf(
          before.find((clip) => clip.id === id)!,
          'horizontal',
        )?.skinId,
      );
    }
    // The other values of the clips, and the clips outside the link, are as they were.
    for (const clip of clipsOf(state.timeline)) {
      const was = before.find((c) => c.id === clip.id)!;
      if (![playfield.id, fail.id, element.id].includes(clip.id)) {
        expect(clip, `${clip.kind} ${clip.id}`).toEqual(was);
      }
    }
    expect(skinOf(state, sound.id)?.skinId).toBe(CLEAN);
    const [after] = playfieldClipsOf(state.timeline);
    expect({ ...after!.look, ignoreBeatmapSkin: true }).toEqual(playfield.look);
  });

  it('shows half ticked when the clips of the link differ', () => {
    const { state, playfield, element, group } = linked();
    expect(
      state.edit({ op: 'setClipSkin', clips: [element.id], ignoreBeatmapSkin: false }).ok,
    ).toBe(true);
    state.select({ clips: [...group.clips] });
    const rows = skinRows(contextOf(state), [playfield]);
    expect(switchIn(rows, 'clip-ignoreBeatmapSkin').getAttribute('aria-checked')).toBe('mixed');
    expect(rowOf(rows, 'playfield:ignoreBeatmapSkin').dataset.mixed).toBe('true');
  });

  it('writes only the gameplay clip when it is selected alone, and leaves cursor size to its own row', () => {
    const { state, playfield, fail, element } = linked();
    state.select({ clips: [playfield.id] });
    const rows = skinRows(contextOf(state), [playfield]);
    switchIn(rows, 'clip-ignoreBeatmapSkin').click();
    expect(skinOf(state, playfield.id)?.ignoreBeatmapSkin).toBe(false);
    expect(skinOf(state, fail.id)?.ignoreBeatmapSkin).toBe(true);
    expect(skinOf(state, element.id)?.ignoreBeatmapSkin).toBe(true);
  });
});

describe('the Skin rows of skin elements', () => {
  const twoElements = (state: StudioState): [ElementClip, ElementClip] => {
    const [a, b] = skinClipsOf(state.timeline).filter(
      (clip): clip is ElementClip => clip.kind === 'element',
    );
    return [a!, b!];
  };

  it('shows the Ignore beatmap skin switch half ticked when the elements differ', () => {
    const { state } = studio();
    const [a, b] = twoElements(state);
    expect(state.edit({ op: 'setClipSkin', clips: [a.id], ignoreBeatmapSkin: false }).ok).toBe(
      true,
    );
    state.select({ clips: [a.id, b.id] });
    const rows = elementSkinRows(state, [a, b]);
    expect(switchIn(rows, 'clip-ignoreBeatmapSkin').getAttribute('aria-checked')).toBe('mixed');
    expect(rowOf(rows, 'skin:ignoreBeatmapSkin').dataset.mixed).toBe('true');
  });

  it('shows the switch as it is when the elements agree, and writes it to each', () => {
    const { state } = studio();
    const [a, b] = twoElements(state);
    state.select({ clips: [a.id, b.id] });
    const rows = elementSkinRows(state, [a, b]);
    const button = switchIn(rows, 'clip-ignoreBeatmapSkin');
    expect(button.getAttribute('aria-checked')).toBe('true');
    button.click();
    expect(skinOf(state, a.id)?.ignoreBeatmapSkin).toBe(false);
    expect(skinOf(state, b.id)?.ignoreBeatmapSkin).toBe(false);
  });
});

describe('the tips of the Skin rows of clips that keep a skin of their own', () => {
  it('say the skin is the clip’s own, and what it changes with', () => {
    const { state, sound, link } = studio();
    state.select({ clips: [...link.clips] });
    expect(gameSoundSkinRow(contextOf(state), [sound]).dataset.tip).toBe(
      'The skin whose hit sounds and effects this clip plays. It is this clip’s own; it changes with the clip it is linked to (Alt-click selects one clip).',
    );
    const [element] = skinClipsOf(state.timeline).filter(
      (clip): clip is ElementClip => clip.kind === 'element',
    );
    state.select({ clips: [element!.id] });
    expect(rowOf(elementSkinRows(state, [element!]), 'skin').dataset.tip).toBe(
      'The skin this clip draws with. It is this clip’s own; to change other clips too, select them together.',
    );
  });
});
