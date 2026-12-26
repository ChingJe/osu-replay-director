/** The cursor an element of the play reads, as the export, the preview and the player give it. */
import { BUILTIN_THEMES, NO_KEYS, defaultSkinIni, validateStylePack } from '@ord/core';
import type { FrameScope, GameFrame, PackCursor, StylePackManifest } from '@ord/core';
import { clipCursorAt, cursorPathOf, PerPlay } from '@ord/core/edit';
import type { EditTimeline, FramePlan, Layer, PlayFacts } from '@ord/core/edit';
import { hudCursor, previewCases } from '@ord/core/style-commands';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { element, gameplay, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { ofSecond, second } from '../../core/test/two-plays-fixtures.ts';
import { Compositor } from '../src/export/compose/compositor.ts';
import { Hud } from '../src/render/hud/hud.ts';
import type { CompositorInput } from '../src/export/compose/compositor.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { computeLayout } from '../src/render/layout.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import { UndrawnLog } from '../src/render/pack/undrawn.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { fillOf } from '../src/style-preview/look-draw.ts';
import { textsIn } from './display-tree.ts';
import { useRecordingCanvases } from './recording-canvas.ts';
import { textsShown } from './element-history.ts';
import { added, videoLook } from './hud-look.ts';
import { FACTS, timingOf } from './project-fixtures.ts';

vi.mock('../src/export/compose/draw-kit.ts', () => ({
  DrawKit: class {
    texture = (name: string) => ({ name });
    clearBlack(): void {}
    clearTransparent(): void {}
    draw(): void {}
    drawMapped(): void {}
    drawTexture(): void {}
    destroy(): void {}
  },
}));
vi.mock('../src/export/compose/offline-card.ts', () => ({ OfflineCard: class {} }));

fakeTextMeasuring();
useRecordingCanvases();

const at = (time: number, x: number): GameFrame => ({ time, position: { x, y: 192 }, keys: [] });
/** Across the playfield from beatmap 0 to 8 s. */
const ACROSS = cursorPathOf([at(0, 0), at(8000, 512)]);
const WITH_CURSOR: PlayFacts = { ...FACTS, cursor: ACROSS };

const hud = (id: string, start: number, inPoint: number) =>
  element(id, 'score', start, 6000, { replay: { inPoint } });

const project = (): EditTimeline =>
  timeline({
    playExtent: { start: -1000, end: 9000 },
    video: [
      videoTrack('main', [gameplay('g', 0, 0, 8000)]),
      videoTrack('hud', [hud('e', 1000, 1500)]),
    ],
  });

const PLAYER_STATE: HudState = {
  score: 0,
  combo: 0,
  maxCombo: 0,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
};

const shown = (cursor: PackCursor | null | undefined) => [
  cursor?.x,
  cursor?.smooth('x', 400),
  cursor?.smooth('y', 1000),
];

function cursorPack(): StylePackManifest {
  const json = {
    format: 'osu-replay-director/style',
    formatVersion: 6,
    id: 'test:score.cursor',
    type: 'score',
    name: 'Cursor',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 300, height: 80, resize: 'scale' },
    place: { x: 10, y: 10 },
    root: [
      {
        type: 'text',
        text: "{fixed(cursor.x ?? -9, 2)} {fixed(cursor.y ?? -9, 2)} {fixed(cursorSmooth('x', 400) ?? -9, 2)}",
        x: 0,
        y: 40,
        size: 20,
      },
    ],
  };
  const result = validateStylePack(json, ['style.json']);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.pack.manifest;
}

describe('the cursor of an element', () => {
  const source = { manifest: cursorPack(), sha256: null } as const;
  beforeAll(() => preparePacks([source]));
  afterAll(() => packResources(source).retire(true));

  it('is what a style reads as cursor.x, cursor.y and cursorSmooth, and no value without one', () => {
    const part = new PackElement({
      pack: source,
      options: {},
      theme: BUILTIN_THEMES.arc,
      hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      media: new AssetMedia(),
      background: () => null,
    });
    part.setVisible(true);
    part.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    const cursor: PackCursor = { x: 0.25, y: -0.5, smooth: (_, ms) => ms / 1000 };
    const state = { client: 'lazer', cursor } as unknown as HudState;
    part.update(state, 1000);
    expect(textsShown(part)).toEqual(['0.25 -0.50 0.40']);
    part.update({ ...state, cursor: null }, 1000);
    expect(textsShown(part)).toEqual(['-9.00 -9.00 -9.00']);
    part.destroy();
  });

  it('is given by the HUD of the player to the element of its clip', async () => {
    const installed = { manifest: source.manifest, sha256: 'c'.repeat(64) };
    setInstalledPacks([{ ...installed, needs: [] }]);
    await preparePacks([installed]);
    const cursor: PackCursor = { x: 0.5, y: 0.25, smooth: () => 0.75 };
    const clip = added('e', 'score', source.manifest.id, {});
    const look = videoLook([clip]);
    const hud = new Hud(
      { image: () => null, animation: () => [], font: () => new Map() } as unknown as SkinTextures,
      defaultSkinIni(),
      { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      {
        ...look,
        shown: (at) =>
          new Map([...look.shown!(at)!].map(([id, shown]) => [id, { ...shown, cursor }])),
      },
    );
    try {
      hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
      hud.update(PLAYER_STATE, 1000);
      expect(textsIn(hud.stack.over)).toContain('0.50 0.25 0.75');
    } finally {
      hud.destroy();
      setInstalledPacks([]);
      packResources(installed).retire(true);
    }
  });

  it('is in a picture of a style folder the cursor of its request', () => {
    const cases = previewCases(source.manifest, BUILTIN_THEMES.arc, {});
    const { request } = cases.find(({ state }) => state === 'cursor-circle')!;
    const [fill] = fillOf(request, source.manifest, 'cursor-circle');
    const scope = {} as FrameScope;
    fill(scope);
    const expected = hudCursor(request as Parameters<typeof hudCursor>[0]);
    expect(expected).not.toBeNull();
    expect(shown(scope.cursor)).toEqual(shown(expected));
  });

  it('is in the player the cursor its clip reads at the moment shown', () => {
    const value = project();
    const { timing } = timingOf(() => value, WITH_CURSOR);
    const expected = clipCursorAt(value, new PerPlay(WITH_CURSOR), 'e', 2500);
    expect(expected).not.toBeNull();
    expect(shown(timing.shown(2500)?.get('e')?.cursor)).toEqual(shown(expected));
    const { timing: none } = timingOf(() => value);
    expect(none.shown(2500)?.get('e')?.cursor).toBeUndefined();
    // The player has the facts of the first play alone: a clip of another reads no cursor.
    const beside = (clip: ReturnType<typeof hud>): EditTimeline => ({
      ...value,
      others: second(-1000, 9000),
      video: [value.video[0]!, videoTrack('hud', [clip])],
    });
    const { plans } = timingOf(() => beside(hud('e', 1000, 1500)), WITH_CURSOR);
    const { plans: theirs } = timingOf(() => beside(ofSecond(hud('e', 1000, 1500))), WITH_CURSOR);
    expect(plans.cursorAt('e', 2500)?.x).toBe(expected!.x);
    expect(theirs.cursorAt('e', 2500)).toBeNull();
  });

  it('is in a frame of the export and the preview the cursor its clip reads at the frame', () => {
    const value = project();
    const facts = new PerPlay(WITH_CURSOR);
    const states: HudState[] = [];
    const elements = {
      has: () => true,
      box: () => ({ x: 0, y: 0, width: 10, height: 10 }),
      styleOf: () => 'style',
      textLines: () => null,
      failureOf: () => null,
      show: (_: string, _rect: unknown, _anchor: string, state: HudState) => {
        states.push(state);
        return { under: null, front: {} };
      },
    };
    const drawn = new Compositor({
      games: new PerPlay({ host: {}, of: () => ({}) }),
      timeline: value,
      facts,
      size: { width: 960, height: 540 },
      makeShot: (index: number) => ({
        session: { prepare() {}, begin() {}, update() {}, advance() {}, stop() {} },
        music: { set() {} },
        captured: { frame: { hud: { client: 'lazer' } }, notifications: [] },
        index,
        time: Number.NaN,
      }),
      scenes: new Map(),
      storyboard: null,
      elements: new PerPlay(elements),
      results: new PerPlay({}),
      resolvedRects: new Map(),
      undrawn: new UndrawnLog(),
    } as unknown as CompositorInput);
    const layer = {
      kind: 'element',
      clipId: 'e',
      look: 'same',
      type: 'score',
      anchor: 'auto',
      placement: {
        rect: null,
        position: [0, 0],
        scale: 1,
        rotation: 0,
        opacity: 1,
        crop: [0, 0, 0, 0],
      },
      clock: 0,
      offline: null,
      data: { kind: 'replay', session: 's', time: 3000 },
    } as unknown as Layer;
    const plan: FramePlan = { layers: [layer], durationMs: 10_000 };
    for (const time of [2500, 4000]) {
      drawn.beginFrame();
      drawn.compose(plan, time, null);
      drawn.endFrame();
      expect(shown(states.at(-1)?.cursor), `${time}`).toEqual(
        shown(clipCursorAt(value, facts, 'e', time)),
      );
    }
    expect(states.at(-1)?.cursor?.x).not.toBe(states.at(-2)?.cursor?.x);
  });
});
