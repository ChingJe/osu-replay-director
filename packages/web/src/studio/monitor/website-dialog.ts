/**
 * What the osu! API adds, told over the studio: a player card drawn without the website and one
 * drawn with it, and the way to set the API up.
 */

import {
  SAMPLE_SCENE_DATA,
  defaultOptions,
  defaultStyleId,
  sceneClock,
  sceneTimingOf,
  sceneValues,
  CLASSIC_THEME,
} from '@ord/core';
import type { SceneData } from '@ord/core';
import { el } from '../../dom.ts';
import { loadHudFont } from '../../render/hud/font.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { stillPack } from '../../render/pack/still-pack.ts';
import { scenePackOf } from '../../scenes/create-scene-view.ts';
import { sceneFill, withoutMissingPictures } from '../../scenes/scene-pack-view.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { samplePictures } from '../../ui/sample-avatar.ts';

/** The pixels of a card's picture, twice what it is shown at or more. */
const SIZE = Object.freeze({ width: 640, height: 360 });

const NO_IMAGES = Object.freeze({ avatar: null, background: null });

/** The sample play as it is without the website. */
function offline(): SceneData {
  const data: SceneData = SAMPLE_SCENE_DATA;
  return { ...data, player: { ...data.player, online: null }, online: null };
}

function playerCard(connected: boolean): HTMLCanvasElement {
  const canvas = el('canvas', {
    attrs: { width: String(SIZE.width), height: String(SIZE.height) },
  });
  const context = canvas.getContext('2d');
  const id = defaultStyleId('playerCard');
  const style = currentStyles().get(id);
  const pack = scenePackOf(id);
  if (context === null || style === undefined || pack === undefined) return canvas;
  const timing = sceneTimingOf(pack.manifest);
  // The card once its entrance is done.
  const clock = sceneClock(timing, timing.settle, timing.natural);
  const values = new Map(sceneValues(connected ? SAMPLE_SCENE_DATA : offline()));
  withoutMissingPictures(values, NO_IMAGES);
  if (connected) values.set('player.avatar', { kind: 'image', source: 'avatar', id: 'sample' });
  // Text drawn before the fonts are loaded would be kept in a fallback font.
  void loadHudFont()
    .then(() =>
      stillPack().paint(
        {
          pack,
          options: defaultOptions(style.options),
          theme: CLASSIC_THEME,
          pictures: samplePictures(),
          fill: sceneFill(values, clock),
          inputs: { dialog: 'website', connected },
          size: SIZE,
        },
        context,
        () => canvas.isConnected,
      ),
    )
    .catch((error: unknown) => console.warn('A picture of a player card was not drawn.', error));
  return canvas;
}

function figure(caption: string, connected: boolean): HTMLElement {
  return el('figure', { attrs: { 'data-card': connected ? 'connected' : 'not-connected' } }, [
    el('div', { class: 'website-adds__picture', attrs: { 'aria-hidden': 'true' } }, [
      playerCard(connected),
    ]),
    el('figcaption', { text: caption }),
  ]);
}

export function openWebsiteDialog(actions: { setUp(): void; hide(): void }): void {
  const dialog = openDialog({ title: 'What the osu! API adds', name: 'website-data' });
  dialog.body.append(
    el('div', { class: 'website-adds' }, [
      figure('Not connected', false),
      figure('Connected', true),
    ]),
    el('p', {
      text: 'Leaderboards, avatars, ranks, best scores and beatmap data. Free, with your own osu! account.',
    }),
  );
  const button = (name: string, variant: string, label: string, run: () => void): HTMLElement => {
    const made = el('button', {
      class: `btn ${variant}`,
      text: label,
      attrs: { type: 'button', 'data-website-action': name },
    });
    made.addEventListener('click', () => {
      dialog.close();
      run();
    });
    return made;
  };
  const setUp = button('setup', 'btn--primary', 'Set up osu! API…', () => actions.setUp());
  setUp.prepend(icon('key-round', 'sm'));
  dialog.footer.classList.add('website-adds__actions');
  dialog.footer.append(
    setUp,
    button('close', '', 'Close', () => {}),
    button('hide', 'btn--ghost', 'Don’t show again', () => actions.hide()),
  );
}
