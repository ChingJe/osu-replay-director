/**
 * The views an export makes of a job's card clips draw what each clip says: the mods a clip hides
 * are left out of what the card reads of the play, and its own beatmap values stand in place of
 * the website's. The card is a made-up pack that writes the mods and the plays as texts.
 */
import { validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { cardClipsOf, cardLookKey } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';

fakeTextMeasuring();

vi.mock('../src/scenes/scene-images.ts', () => ({ loadTexture: () => Promise.resolve(null) }));
vi.mock('../src/render/hud/font.ts', async (original) => ({
  ...(await original<typeof import('../src/render/hud/font.ts')>()),
  loadHudFont: () => Promise.resolve(),
}));

const { createCardViews } = await import('../src/export/card-views.ts');

const MANIFEST = {
  format: 'osu-replay-director/style',
  formatVersion: 3,
  id: 'test:beatmapCard.mods',
  type: 'beatmapCard',
  name: 'Mods',
  version: '1.0.0',
  author: 'tester',
  license: 'CC0-1.0',
  box: { width: 1920, height: 1080, resize: 'scale' },
  place: { x: 0, y: 0 },
  scene: { natural: 4000 },
  root: [
    { type: 'text', id: 'mods', text: "mods:{play.mods.text ?? ''}", x: 0, y: 0, size: 20 },
    { type: 'text', id: 'plays', text: 'plays:{beatmap.playCount.text}', x: 0, y: 40, size: 20 },
  ],
} as unknown as StylePackManifest;

let source: ReturnType<typeof scenePackOf>;
afterAll(() => {
  if (source !== undefined) packResources(source).retire(true);
  setInstalledPacks([]);
});

/** The text beginning with `start` that the card of a job writes, for a play with HD and HR. */
async function written(
  start: 'mods:' | 'plays:',
  own: Pick<SceneClip, 'hiddenMods' | 'beatmap'>,
): Promise<string> {
  const checked = validateStylePack(JSON.parse(JSON.stringify(MANIFEST)), [], {
    allowBuiltin: false,
  });
  if (!checked.ok) throw new Error('the made-up pack is not sound');
  setInstalledPacks([
    { sha256: 'a'.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs },
  ]);
  source = scenePackOf(MANIFEST.id)!;
  await preparePacks([source as PackSource]);
  const job = sampleExportJob();
  const card = cardClipsOf(job.timeline).find((clip) => clip.scene === 'beatmapCard')!;
  card.styleId = MANIFEST.id;
  card.options = {};
  delete card.hiddenMods;
  Object.assign(card, own);
  const data = sampleSceneData({ online: true, failed: false });
  data.play.mods = [{ acronym: 'HD' }, { acronym: 'HR' }] as never;
  const views = await createCardViews({
    job,
    scenes: { data, dataFor: () => data },
    avatarUrl: null,
  } as never);
  const view = views.get(cardLookKey(card))!;
  view.update(100, 4000);
  const texts: string[] = [];
  const walk = (node: Container): void => {
    if (node instanceof Text) texts.push(node.text);
    for (const child of node.children) walk(child as Container);
  };
  walk(view.display as unknown as Container);
  for (const entry of views.values()) entry.destroy();
  return texts.find((text) => text.startsWith(start)) ?? '';
}

describe('the beatmap card an export makes of a card clip', () => {
  it('reads every mod of the play when the clip hides none', async () => {
    expect(await written('mods:', {})).toBe('mods:HD HR');
  });

  it('leaves out the mod the clip hides', async () => {
    expect(await written('mods:', { hiddenMods: ['HD'] })).toBe('mods:HR');
  });

  it('writes the clip’s own beatmap value', async () => {
    expect(await written('plays:', { beatmap: { playCount: 7 } })).toBe('plays:7');
  });
});
