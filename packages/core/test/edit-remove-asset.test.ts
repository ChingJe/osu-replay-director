import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import { choiceWithoutAsset } from '../src/layout/layout-assets.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import { addedElement, audioTrack, element, media, timeline, videoTrack } from './edit-fixtures.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-pack/pack-style.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';

const VIDEO = 'a'.repeat(64);
const PICTURE = 'b'.repeat(64);
const SOUND = 'c'.repeat(64);
const OTHER_SOUND = 'd'.repeat(64);

const ref = (sha256: string, name: string, type: 'mp3' | 'png' | 'mp4' = 'mp3') => ({
  sha256,
  type,
  name,
});

/** The default layout with a video (with sound) and a picture of the library, and a text. */
function layout(): VideoLayout {
  const base = defaultLayout();
  base.elements.push(
    addedElement('custom-video', 'video', {
      name: 'Backdrop video',
      options: { file: VIDEO, audio: 'mix' },
    }),
    addedElement('custom-image', 'image', { options: { file: PICTURE } }),
    addedElement('custom-text', 'text'),
  );
  return base;
}

/**
 * V1 `back` (two clips of the video), V2 `logo` (the picture), V3 `words` (a text); A1 `cam`
 * (the video's sound, linked to its first clip), A2 `music` (a sound file of the library
 * and another one).
 */
function scenario(): EditTimeline {
  const first = element('v1', 'custom-video', 0, 5000);
  const second = element('v2', 'custom-video', 141_000, 8000);
  return timeline({
    video: [
      videoTrack('back', [first, second], { name: 'Backdrop' }),
      videoTrack('logo', [element('p1', 'custom-image', 1000, 4000)]),
      videoTrack('words', [element('t1', 'custom-text', 2000, 2000)]),
    ],
    audio: [
      audioTrack('cam', [
        media('m1', 0, 5000, { source: { kind: 'element', elementId: 'custom-video' } }),
      ]),
      audioTrack(
        'music',
        [
          media('s1', 5000, 3000, { source: { kind: 'asset', asset: ref(SOUND, 'voice.mp3') } }),
          media('s2', 9000, 3000, {
            source: { kind: 'asset', asset: ref(OTHER_SOUND, 'other.mp3') },
          }),
        ],
        { name: 'Voice' },
      ),
    ],
    links: [{ id: 'link-v1', clips: ['m1', 'v1'], fadesLinked: true }],
  });
}

const valid = (tl: EditTimeline, ly: VideoLayout): string | null =>
  editTimelineProblem(tl, {
    layout: ly,
    assets: [ref(SOUND, 'voice.mp3'), ref(OTHER_SOUND, 'other.mp3')],
  });

const clipIds = (tl: EditTimeline): string[] =>
  [...tl.video, ...tl.audio].flatMap((track) => track.clips.map((clip) => clip.id));

describe('assetUses', () => {
  it('lists the element that names a file and every clip that would go with it', () => {
    const uses = assetUses(layout(), scenario(), VIDEO);
    expect(uses.elements).toEqual([{ id: 'custom-video', name: 'Backdrop video' }]);
    expect(uses.clips).toEqual([
      {
        id: 'v1',
        kind: 'video',
        track: 'V1',
        trackName: 'Backdrop',
        start: 0,
        end: 5000,
        name: 'Backdrop video',
      },
      {
        id: 'v2',
        kind: 'video',
        track: 'V1',
        trackName: 'Backdrop',
        start: 141_000,
        end: 149_000,
        name: 'Backdrop video',
      },
      {
        id: 'm1',
        kind: 'audio',
        track: 'A1',
        trackName: '',
        start: 0,
        end: 5000,
        name: 'Backdrop video',
      },
    ]);
  });

  it('names a clip by its own name when it has one', () => {
    const tl = scenario();
    tl.video[0]!.clips[0]!.name = 'Opening';
    expect(assetUses(layout(), tl, VIDEO).clips[0]!.name).toBe('Opening');
  });

  it('lists the sound clips that play the file itself, and no element', () => {
    const uses = assetUses(layout(), scenario(), SOUND);
    expect(uses.elements).toEqual([]);
    expect(uses.clips).toEqual([
      {
        id: 's1',
        kind: 'audio',
        track: 'A2',
        trackName: 'Voice',
        start: 5000,
        end: 8000,
        name: 'voice.mp3',
      },
    ]);
  });

  it('is empty for a file nothing uses', () => {
    expect(assetUses(layout(), scenario(), 'e'.repeat(64))).toEqual({
      elements: [],
      scenes: [],
      clips: [],
    });
  });

  it('does not take a hash written under an option that is no file for a use', () => {
    const ly = layout();
    const text = ly.elements.find((e) => e.id === 'custom-text')!;
    text.options = { ...text.options, text: PICTURE };
    expect(assetUses(ly, scenario(), PICTURE).elements.map((e) => e.id)).toEqual(['custom-image']);
  });
});

describe('removeAssetUses', () => {
  it('deletes the element with its clips, its sound clips and their links', () => {
    const before = layout();
    const result = removeAssetUses(before, scenario(), VIDEO);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    expect(result.layout.elements.some((e) => e.id === 'custom-video')).toBe(false);
    expect(result.layout.elements.map((e) => e.id)).toEqual(
      before.elements.map((e) => e.id).filter((id) => id !== 'custom-video'),
    );
    expect(clipIds(result.timeline)).toEqual(['p1', 't1', 's1', 's2']);
    expect(result.timeline.links).toEqual([]);
    // The tracks the clips left empty are gone too.
    expect(result.timeline.video.map((t) => t.id)).toEqual(['logo', 'words']);
    expect(result.timeline.audio.map((t) => t.id)).toEqual(['music']);
    expect(valid(result.timeline, result.layout)).toBeNull();
  });

  it('deletes only the sound clips that play a file, and leaves everything else', () => {
    const before = layout();
    const result = removeAssetUses(before, scenario(), SOUND);
    if (!result.ok) throw new Error(result.reason);
    expect(result.layout).toEqual(before);
    expect(clipIds(result.timeline)).toEqual(['v1', 'v2', 'p1', 't1', 'm1', 's2']);
    expect(result.timeline.links).toHaveLength(1);
    expect(valid(result.timeline, result.layout)).toBeNull();
  });

  it('takes the track out when its last clip goes, and keeps one that still has clips', () => {
    const tl = scenario();
    tl.audio[1]!.clips.splice(1, 1);
    const result = removeAssetUses(layout(), tl, SOUND);
    if (!result.ok) throw new Error(result.reason);
    expect(result.timeline.audio.map((t) => t.id)).toEqual(['cam']);
  });

  it('removes the picture and nothing of the video', () => {
    const result = removeAssetUses(layout(), scenario(), PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(result.layout.elements.some((e) => e.id === 'custom-image')).toBe(false);
    expect(result.layout.elements.some((e) => e.id === 'custom-video')).toBe(true);
    expect(clipIds(result.timeline)).toEqual(['v1', 'v2', 't1', 'm1', 's1', 's2']);
  });

  it('reports what it removed', () => {
    const result = removeAssetUses(layout(), scenario(), VIDEO);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses).toEqual(assetUses(layout(), scenario(), VIDEO));
  });

  it('changes nothing for a file the project does not use', () => {
    const ly = layout();
    const tl = scenario();
    const result = removeAssetUses(ly, tl, 'e'.repeat(64));
    expect(result).toMatchObject({ ok: true, changed: false });
    if (!result.ok) return;
    expect(result.layout).toBe(ly);
    expect(result.timeline).toBe(tl);
  });

  it('refuses, changing nothing, when a clip to delete is on a locked track', () => {
    const tl = scenario();
    tl.video[0]!.locked = true;
    expect(removeAssetUses(layout(), tl, VIDEO)).toEqual({ ok: false, reason: 'V1 is locked' });
    const audio = scenario();
    audio.audio[1]!.locked = true;
    expect(removeAssetUses(layout(), audio, SOUND)).toEqual({ ok: false, reason: 'A2 is locked' });
  });

  it('refuses when only the track of the sound is locked, naming the sound track', () => {
    const tl = scenario();
    tl.audio[0]!.locked = true;
    expect(removeAssetUses(layout(), tl, VIDEO)).toEqual({ ok: false, reason: 'A1 is locked' });
  });

  it('is not stopped by a locked track that holds no clip of the file', () => {
    const tl = scenario();
    tl.video[2]!.locked = true;
    expect(removeAssetUses(layout(), tl, PICTURE)).toMatchObject({ ok: true, changed: true });
  });

  it('gives back the layout itself when no element goes with the file', () => {
    const ly = layout();
    const result = removeAssetUses(ly, scenario(), SOUND);
    if (!result.ok) throw new Error(result.reason);
    expect(result.layout).toBe(ly);
    const gone = removeAssetUses(ly, scenario(), PICTURE);
    if (!gone.ok) throw new Error(gone.reason);
    expect(gone.layout).not.toBe(ly);
  });

  it('does not change its inputs', () => {
    const ly = layout();
    const tl = scenario();
    const copies = [JSON.stringify(ly), JSON.stringify(tl)];
    removeAssetUses(ly, tl, VIDEO);
    expect([JSON.stringify(ly), JSON.stringify(tl)]).toEqual(copies);
  });
});

describe('a card whose option names a library file', () => {
  /** The registry with a card pack that has a picture option, and the scenes: the player card in it. */
  function withCard(picture: string): {
    registry: ReturnType<typeof registryWithPacks>;
    scenes: NonNullable<Parameters<typeof assetUses>[4]>;
  } {
    const checked = validateStylePack(
      JSON.parse(JSON.stringify(scenePackManifest('playerCard', { picture: true }))),
      ['style.json'],
    );
    if (!checked.ok) throw new Error('the pack is not sound');
    const registry = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(checked.pack.manifest, checked.pack.needs, 'e'.repeat(64)),
    ]);
    return {
      registry,
      scenes: {
        playerCard: { styleId: 'example:playerCard.plain', options: { bar: true, picture } },
        beatmapCard: { styleId: 'builtin:beatmapCard.classic', options: {} },
      },
    };
  }

  it('counts as a use of the file, once for each card', () => {
    const { registry, scenes } = withCard(PICTURE);
    expect(assetUses(layout(), scenario(), PICTURE, registry, scenes).scenes).toEqual([
      { kind: 'playerCard' },
    ]);
    // The layout's element names the same picture: both are uses.
    expect(assetUses(layout(), scenario(), PICTURE, registry, scenes).elements).toHaveLength(1);
    expect(assetUses(layout(), scenario(), VIDEO, registry, scenes).scenes).toEqual([]);
    // Without the scenes, none is counted.
    expect(assetUses(layout(), scenario(), PICTURE, registry).scenes).toEqual([]);
  });

  it('is left in place with the option emptied when the file is removed', () => {
    const file = 'f'.repeat(64);
    const { registry, scenes } = withCard(file);
    const given = scenario();
    const result = removeAssetUses(layout(), given, file, registry, scenes);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    // No clip goes with the card's option, so the time line is the one given, not a copy.
    expect(result.timeline).toBe(given);
    expect(result.scenes.playerCard).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: true, picture: '' },
    });
    // Nothing else of the project moves: the layout and the time line are the ones given.
    expect(result.layout.elements).toHaveLength(layout().elements.length);
    expect(clipIds(result.timeline)).toEqual(clipIds(scenario()));
    expect(result.uses.scenes).toEqual([{ kind: 'playerCard' }]);
    // The choice that names nothing is the one given.
    expect(result.scenes.beatmapCard).toBe(scenes.beatmapCard);
  });

  it('changes nothing when no card names the file', () => {
    const { registry, scenes } = withCard(PICTURE);
    const result = removeAssetUses(layout(), scenario(), 'e'.repeat(64), registry, scenes);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(false);
    expect(result.scenes).toBe(scenes);
  });
});

describe('a scene choice without a file', () => {
  const file = 'f'.repeat(64);
  const { registry } = (() => {
    const checked = validateStylePack(
      JSON.parse(JSON.stringify(scenePackManifest('playerCard', { picture: true }))),
      ['style.json'],
    );
    if (!checked.ok) throw new Error('the pack is not sound');
    return {
      registry: registryWithPacks(BUILTIN_STYLES, [
        packStyleDefinition(checked.pack.manifest, checked.pack.needs, 'e'.repeat(64)),
      ]),
    };
  })();

  it('empties only the options of the asset kind that name the file', () => {
    const choice = {
      styleId: 'example:playerCard.plain',
      // `colour` is an option of another kind that happens to read the same text.
      options: { bar: true, colour: file, picture: file },
    };
    expect(choiceWithoutAsset(choice, file, registry).options).toEqual({
      bar: true,
      colour: file,
      picture: '',
    });
  });

  it('is the choice itself when no option names the file, or its style is not known', () => {
    const plain = { styleId: 'example:playerCard.plain', options: { bar: true, picture: '' } };
    expect(choiceWithoutAsset(plain, file, registry)).toBe(plain);
    const unknown = { styleId: 'example:playerCard.gone', options: { picture: file } };
    expect(choiceWithoutAsset(unknown, file, registry)).toBe(unknown);
  });
});
