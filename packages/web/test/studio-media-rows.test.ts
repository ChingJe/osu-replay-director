/**
 * What the Media tab lists: the project's media list, then the files the project uses without
 * listing them, each once, with how much of the project uses it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defaultLayout, validateStylePack } from '@ord/core';
import type { AssetInfo, AssetRef, PlacedElement, StylePackManifest } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { MAX_ASSETS } from '@ord/core';
import { withMedia, withoutMedia } from '../src/studio/media/media-list.ts';
import { mediaKind, mediaRows, mediaUse, useText } from '../src/studio/media/media-rows.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { newTimeline } from './project-fixtures.ts';

const VIDEO = 'a'.repeat(64);
const PICTURE = 'b'.repeat(64);
const SOUND = 'c'.repeat(64);
const SPARE = 'd'.repeat(64);

const ref = (sha256: string, name: string, type: AssetRef['type'] = 'png'): AssetRef => ({
  sha256,
  type,
  name,
});

const info = (sha256: string, name: string, type: AssetRef['type']): AssetInfo => ({
  sha256,
  type,
  name,
  bytes: 10,
  durationMs: null,
  lastUsedMs: 0,
});

const LIBRARY = new Map<string, AssetInfo>([
  [VIDEO, info(VIDEO, 'bg-loop.mp4', 'mp4')],
  [PICTURE, info(PICTURE, 'logo.png', 'png')],
  [SOUND, info(SOUND, 'voice.wav', 'wav')],
  [SPARE, info(SPARE, 'spare.png', 'png')],
]);

const nameOf = (sha256: string): string => `${sha256.slice(0, 4)}…`;

function element(id: string, type: 'image' | 'video', file: string): PlacedElement {
  return {
    id,
    type,
    styleId: `builtin:${type}.plain`,
    options: { file },
    rect: { x: 0, y: 0, width: 100, height: 100 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
}

function project(media: AssetRef[]) {
  const layout = defaultLayout();
  layout.elements.push(element('custom-1', 'video', VIDEO), element('custom-2', 'image', PICTURE));
  const timeline: EditTimeline = { ...newTimeline(layout) };
  return { layout, timeline, media };
}

describe('mediaRows', () => {
  it('lists the media list first, in its order, then what is used and not listed', () => {
    const rows = mediaRows(
      project([ref(SPARE, 'spare.png'), ref(PICTURE, 'logo.png')]),
      LIBRARY,
      nameOf,
    );
    expect(rows.map((row) => row.sha256)).toEqual([SPARE, PICTURE, VIDEO]);
  });

  it('lists a file once, whether it is listed, used or both', () => {
    const rows = mediaRows(project([ref(VIDEO, 'bg-loop.mp4', 'mp4')]), LIBRARY, nameOf);
    expect(rows.map((row) => row.sha256)).toEqual([VIDEO, PICTURE]);
  });

  it('lists a file the project only lists, and one only the layout uses', () => {
    const none = mediaRows({ ...project([]), layout: defaultLayout() }, LIBRARY, nameOf);
    expect(none).toEqual([]);
    const listed = mediaRows(
      { ...project([ref(SPARE, 'spare.png')]), layout: defaultLayout() },
      LIBRARY,
      nameOf,
    );
    expect(listed.map((row) => row.sha256)).toEqual([SPARE]);
  });

  it('lists the sound files of the time line after the layout’s files', () => {
    const base = project([]);
    const timeline = structuredClone(base.timeline);
    timeline.audio.push({
      id: 'voice-track',
      kind: 'audio',
      name: '',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      clips: [
        {
          id: 'voice-1',
          kind: 'media',
          start: 0,
          disabled: false,
          name: null,
          fadeInMs: 0,
          fadeOutMs: 0,
          gainDb: 0,
          volume: [],
          source: { kind: 'asset', asset: ref(SOUND, 'voice.wav', 'wav') },
          inPoint: 0,
          duration: 1000,
          stream: 0,
          loop: false,
          speed: 1,
          keepPitch: true,
        },
      ],
    });
    const rows = mediaRows({ ...base, timeline }, LIBRARY, nameOf);
    expect(rows.map((row) => row.sha256)).toEqual([VIDEO, PICTURE, SOUND]);
  });

  it('shows a listed file by what the library knows of it, else by what the list kept', () => {
    const renamed = mediaRows(project([ref(SPARE, 'old name.png')]), LIBRARY, nameOf);
    expect(renamed[0]).toEqual(ref(SPARE, 'spare.png'));
    const gone = mediaRows(project([ref(SPARE, 'old name.png')]), new Map(), nameOf);
    expect(gone[0]).toEqual(ref(SPARE, 'old name.png'));
    // A used file the library lost is a picture named by its hash.
    expect(gone.find((row) => row.sha256 === VIDEO)).toEqual(ref(VIDEO, nameOf(VIDEO)));
  });
});

describe('mediaUse and useText', () => {
  it('counts the clips and the elements that use a file', () => {
    const base = project([]);
    expect(mediaUse(base, VIDEO)).toEqual({ clips: expect.any(Number), elements: 1, cards: 0 });
    expect(mediaUse(base, VIDEO).clips).toBeGreaterThan(0);
    expect(mediaUse(base, SPARE)).toEqual({ clips: 0, elements: 0, cards: 0 });
  });

  it('says it in words', () => {
    expect(useText({ clips: 2, elements: 1, cards: 0 })).toBe('2 clips · 1 element');
    expect(useText({ clips: 1, elements: 2, cards: 1 })).toBe('1 clip · 2 elements · 1 card');
    expect(useText({ clips: 0, elements: 1, cards: 0 })).toBe('1 element');
    expect(useText({ clips: 0, elements: 0, cards: 2 })).toBe('2 cards');
    expect(useText({ clips: 0, elements: 0, cards: 0 })).toBe('Not used yet');
  });

  describe('with a card that shows a file of the library', () => {
    const CARD_PICTURE = 'e'.repeat(64);

    /** A project whose player card is in a pack with a picture option naming `CARD_PICTURE`. */
    function withCard() {
      const manifest = scenePackManifest('playerCard', {
        picture: true,
      }) as unknown as StylePackManifest;
      const checked = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
      if (!checked.ok) throw new Error('the pack is not sound');
      setInstalledPacks([{ sha256: 'c'.repeat(64), manifest, needs: checked.pack.needs }]);
      return {
        ...project([]),
        scenes: {
          playerCard: {
            styleId: 'example:playerCard.plain',
            options: { bar: true, colour: '#ff5050', size: 96, picture: CARD_PICTURE },
          },
          beatmapCard: { styleId: 'builtin:beatmapCard.arc', options: {} },
          results: { styleId: 'builtin:results.arc', options: {} },
        },
      };
    }

    afterEach(() => setInstalledPacks([]));

    it('counts the card as a use of the file', () => {
      expect(mediaUse(withCard(), CARD_PICTURE)).toEqual({ clips: 0, elements: 0, cards: 1 });
      expect(mediaUse(withCard(), SPARE).cards).toBe(0);
    });

    it('lists the file among the files the project uses, though the media list lacks it', () => {
      const rows = mediaRows(withCard(), new Map(), nameOf);
      expect(rows.map((row) => row.sha256)).toContain(CARD_PICTURE);
    });
  });
});

describe('withMedia and withoutMedia', () => {
  it('adds files after the list, once each', () => {
    const list = [ref(PICTURE, 'logo.png')];
    const next = withMedia(list, [
      ref(SPARE, 'spare.png'),
      ref(PICTURE, 'other.png'),
      ref(SPARE, 'x'),
    ]);
    expect(next).toEqual([ref(PICTURE, 'logo.png'), ref(SPARE, 'spare.png')]);
    expect(list).toHaveLength(1);
  });

  it('refuses a list of more files than a project may name', () => {
    const full = Array.from({ length: MAX_ASSETS }, (_, n) =>
      ref(n.toString(16).padStart(64, '0'), 'f'),
    );
    expect(withMedia(full, [ref(full[0]!.sha256, 'again')])).toEqual(full);
    expect(withMedia(full, [ref('f'.repeat(64), 'one more')])).toBeNull();
  });

  it('takes a file out', () => {
    expect(withoutMedia([ref(PICTURE, 'a'), ref(SPARE, 'b')], PICTURE)).toEqual([ref(SPARE, 'b')]);
    expect(withoutMedia([ref(PICTURE, 'a')], SPARE)).toEqual([ref(PICTURE, 'a')]);
  });
});

describe('what kind a file is', () => {
  it('calls every sound file a sound, an M4A too, and a movie a video', () => {
    for (const type of ['mp3', 'ogg', 'wav', 'flac', 'm4a'] as const) {
      expect(mediaKind(type), type).toBe('Sound');
    }
    for (const type of ['mp4', 'mov', 'webm', 'mkv'] as const)
      expect(mediaKind(type), type).toBe('Video');
    for (const type of ['png', 'jpeg', 'webp', 'gif'] as const)
      expect(mediaKind(type), type).toBe('Picture');
  });
});
