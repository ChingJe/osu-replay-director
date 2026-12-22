import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import type { AssetScenes } from '../src/edit/remove-asset.ts';
import { choiceWithoutAsset } from '../src/style-packs/style-assets.ts';
import { audioTrack, element, media, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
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

/**
 * V1 `back` (two clips of the video), V2 `logo` (the picture), V3 `words` (a text); A1 `cam`
 * (the video's sound, linked to its first clip), A2 `music` (a sound file of the library
 * and another one).
 */
function scenario(): EditTimeline {
  const first = element('v1', 'video', 0, 5000, { options: { file: VIDEO }, name: null });
  const second = element('v2', 'video', 141_000, 8000, { options: { file: VIDEO } });
  return timeline({
    video: [
      videoTrack('back', [first, second], { name: 'Backdrop' }),
      videoTrack('logo', [element('p1', 'image', 1000, 4000, { options: { file: PICTURE } })]),
      videoTrack('words', [element('t1', 'text', 2000, 2000)]),
    ],
    audio: [
      audioTrack('cam', [
        media('m1', 0, 5000, {
          source: { kind: 'asset', asset: ref(VIDEO, 'backdrop.mp4', 'mp4') },
        }),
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

const valid = (tl: EditTimeline): string | null =>
  editTimelineProblem(tl, {
    looks: 'stored',
    assets: [
      ref(SOUND, 'voice.mp3'),
      ref(OTHER_SOUND, 'other.mp3'),
      ref(VIDEO, 'backdrop.mp4', 'mp4'),
    ],
  });

const clipIds = (tl: EditTimeline): string[] =>
  [...tl.video, ...tl.audio].flatMap((track) => track.clips.map((clip) => clip.id));

describe('assetUses', () => {
  it('lists every clip that names a file or plays it', () => {
    const uses = assetUses(scenario(), VIDEO);
    expect(uses.clips).toEqual([
      {
        id: 'v1',
        kind: 'video',
        track: 'V1',
        trackName: 'Backdrop',
        start: 0,
        end: 5000,
        name: 'Video',
      },
      {
        id: 'v2',
        kind: 'video',
        track: 'V1',
        trackName: 'Backdrop',
        start: 141_000,
        end: 149_000,
        name: 'Video',
      },
      {
        id: 'm1',
        kind: 'audio',
        track: 'A1',
        trackName: '',
        start: 0,
        end: 5000,
        name: 'backdrop.mp4',
      },
    ]);
  });

  it('names a clip by its own name when it has one', () => {
    const tl = scenario();
    tl.video[0]!.clips[0]!.name = 'Opening';
    expect(assetUses(tl, VIDEO).clips[0]!.name).toBe('Opening');
  });

  it('lists the sound clips that play the file itself', () => {
    const uses = assetUses(scenario(), SOUND);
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
    expect(assetUses(scenario(), 'e'.repeat(64))).toEqual({ cards: [], clips: [], pictures: [] });
  });

  it('does not take a hash written under an option that is no file for a use', () => {
    const tl = scenario();
    const text = tl.video[2]!.clips[0] as ElementClip;
    text.options = { ...text.options, text: PICTURE };
    expect(assetUses(tl, PICTURE).clips.map((c) => c.id)).toEqual(['p1']);
  });
});

describe('removeAssetUses', () => {
  it('deletes the clips that show the file, its sound clips and their links', () => {
    const result = removeAssetUses(scenario(), VIDEO);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    expect(clipIds(result.timeline)).toEqual(['p1', 't1', 's1', 's2']);
    expect(result.timeline.links).toEqual([]);
    // The tracks the clips left empty are gone too.
    expect(result.timeline.video.map((t) => t.id)).toEqual(['logo', 'words']);
    expect(result.timeline.audio.map((t) => t.id)).toEqual(['music']);
    expect(valid(result.timeline)).toBeNull();
  });

  it('deletes only the sound clips that play a file, and leaves everything else', () => {
    const result = removeAssetUses(scenario(), SOUND);
    if (!result.ok) throw new Error(result.reason);
    expect(clipIds(result.timeline)).toEqual(['v1', 'v2', 'p1', 't1', 'm1', 's2']);
    expect(result.timeline.links).toHaveLength(1);
    expect(valid(result.timeline)).toBeNull();
  });

  it('takes the track out when its last clip goes, and keeps one that still has clips', () => {
    const tl = scenario();
    tl.audio[1]!.clips.splice(1, 1);
    const result = removeAssetUses(tl, SOUND);
    if (!result.ok) throw new Error(result.reason);
    expect(result.timeline.audio.map((t) => t.id)).toEqual(['cam']);
  });

  it('removes the picture and nothing of the video', () => {
    const result = removeAssetUses(scenario(), PICTURE);
    if (!result.ok) throw new Error(result.reason);
    expect(clipIds(result.timeline)).toEqual(['v1', 'v2', 't1', 'm1', 's1', 's2']);
  });

  it('reports what it removed', () => {
    const result = removeAssetUses(scenario(), VIDEO);
    if (!result.ok) throw new Error(result.reason);
    expect(result.uses).toEqual(assetUses(scenario(), VIDEO));
  });

  it('changes nothing for a file the project does not use', () => {
    const tl = scenario();
    const result = removeAssetUses(tl, 'e'.repeat(64));
    expect(result).toMatchObject({ ok: true, changed: false });
    if (!result.ok) return;
    expect(result.timeline).toBe(tl);
  });

  it.each([
    ['its start', { edge: 'start', clip: 'p1' }, []],
    ['its end', { edge: 'end', clip: 'p1' }, []],
    ['its cut to the next clip', { edge: 'join', left: 'p1', right: 'p2', align: 'center' }, []],
    ['another clip', { edge: 'end', clip: 'p2' }, ['tr']],
  ] as const)(
    'takes the transitions of the deleted clips out and no other: one on %s',
    (_where, at, left) => {
      const tl = timeline({
        video: [
          videoTrack('pictures', [
            element('p1', 'image', 0, 2000, { options: { file: PICTURE } }),
            element('p2', 'image', at.edge === 'end' ? 3000 : 2000, 2000, {
              options: { file: VIDEO },
            }),
          ]),
        ],
      });
      tl.video[0]!.transitions = [{ id: 'tr', kind: 'crossDissolve', durationMs: 500, at }];
      expect(valid(tl)).toBeNull();
      const result = removeAssetUses(tl, PICTURE);
      if (!result.ok) throw new Error(result.reason);
      expect(result.timeline.video[0]!.transitions.map((t) => t.id)).toEqual(left);
      expect(valid(result.timeline)).toBeNull();
    },
  );

  it('refuses, changing nothing, when a clip to delete is on a locked track', () => {
    const tl = scenario();
    tl.video[0]!.locked = true;
    expect(removeAssetUses(tl, VIDEO)).toEqual({ ok: false, reason: 'V1 is locked' });
    const audio = scenario();
    audio.audio[1]!.locked = true;
    expect(removeAssetUses(audio, SOUND)).toEqual({ ok: false, reason: 'A2 is locked' });
  });

  it('refuses when only the track of the sound is locked, naming the sound track', () => {
    const tl = scenario();
    tl.audio[0]!.locked = true;
    expect(removeAssetUses(tl, VIDEO)).toEqual({ ok: false, reason: 'A1 is locked' });
  });

  it('is not stopped by a locked track that holds no clip of the file', () => {
    const tl = scenario();
    tl.video[2]!.locked = true;
    expect(removeAssetUses(tl, PICTURE)).toMatchObject({ ok: true, changed: true });
  });

  it('does not change its inputs', () => {
    const tl = scenario();
    const copy = JSON.stringify(tl);
    removeAssetUses(tl, VIDEO);
    expect(JSON.stringify(tl)).toBe(copy);
  });
});

describe('a card whose option names a library file', () => {
  /** The registry with a card pack that has a picture option. */
  function packRegistry(): ReturnType<typeof registryWithPacks> {
    const checked = validateStylePack(
      JSON.parse(JSON.stringify(scenePackManifest('playerCard', { picture: true }))),
      ['style.json'],
    );
    if (!checked.ok) throw new Error('the pack is not sound');
    return registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(checked.pack.manifest, checked.pack.needs, 'e'.repeat(64)),
    ]);
  }

  /** The scenario with two player cards in the pack's style (one names `picture`) and a results card. */
  function withCards(picture: string): { timeline: EditTimeline; scenes: AssetScenes } {
    const tl = scenario();
    const style = 'example:playerCard.plain';
    tl.video.push(
      videoTrack('cards', [
        scene('c1', 0, 3000, { styleId: style, options: { bar: true, picture } }),
        scene('c2', 4000, 3000, { styleId: style, options: { bar: true, picture: '' } }),
        scene('c3', 8000, 3000, { scene: 'results' }),
      ]),
    );
    return {
      timeline: tl,
      scenes: {
        playerCard: [{ styleId: style, options: { bar: true, picture } }],
        beatmapCard: [{ styleId: 'builtin:beatmapCard.arc', options: {} }],
      },
    };
  }

  it('counts as a use of the file, once for each card clip', () => {
    const registry = packRegistry();
    const { timeline: tl } = withCards(PICTURE);
    expect(assetUses(tl, PICTURE, registry).cards).toEqual([{ id: 'c1', kind: 'playerCard' }]);
    // The picture clip names the same file: both are uses.
    expect(assetUses(tl, PICTURE, registry).clips).toHaveLength(1);
    expect(assetUses(tl, VIDEO, registry).cards).toEqual([]);
    // A card that names nothing is no use.
    expect(assetUses(scenario(), PICTURE, registry).cards).toEqual([]);
  });

  it('is left in place with the option emptied when the file is removed', () => {
    const file = 'f'.repeat(64);
    const registry = packRegistry();
    const { timeline: given, scenes } = withCards(file);
    const before = JSON.stringify(given);
    const result = removeAssetUses(given, file, registry, scenes);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    const cards = result.timeline.video.find((track) => track.id === 'cards')!.clips;
    expect(cards.map((clip) => clip.id)).toEqual(['c1', 'c2', 'c3']);
    expect(cards[0]).toMatchObject({
      styleId: 'example:playerCard.plain',
      options: { bar: true, picture: '' },
    });
    // The card that did not name the file is as it was, and so is the rest of the project.
    expect(cards[1]).toEqual(given.video.find((t) => t.id === 'cards')!.clips[1]);
    expect(clipIds(result.timeline)).toEqual(clipIds(given));
    // The look of new cards is cleared too, though it is not among the uses.
    expect(result.scenes.playerCard![0]).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: true, picture: '' },
    });
    expect(result.uses.cards).toEqual([{ id: 'c1', kind: 'playerCard' }]);
    expect(result.scenes.beatmapCard).toBe(scenes.beatmapCard);
    // The timeline given is unchanged.
    expect(JSON.stringify(given)).toBe(before);
  });

  it('refuses, changing nothing, when a card to change is on a locked track', () => {
    const registry = packRegistry();
    const { timeline: tl, scenes } = withCards(PICTURE);
    tl.video.find((track) => track.id === 'cards')!.locked = true;
    const result = removeAssetUses(tl, PICTURE, registry, scenes);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/^V\d+ is locked$/);
  });

  it('clears the look of new cards even when no card clip names the file', () => {
    const file = 'f'.repeat(64);
    const registry = packRegistry();
    const { scenes } = withCards(file);
    const given = scenario();
    const result = removeAssetUses(given, file, registry, scenes);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    expect(result.timeline).toBe(given);
    expect(result.scenes.playerCard![0]).toMatchObject({ options: { picture: '' } });
  });

  it('changes nothing when no card names the file', () => {
    const registry = packRegistry();
    const { timeline: tl, scenes } = withCards(PICTURE);
    const result = removeAssetUses(tl, 'e'.repeat(64), registry, scenes);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(false);
    expect(result.scenes).toBe(scenes);
    expect(result.timeline).toBe(tl);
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
