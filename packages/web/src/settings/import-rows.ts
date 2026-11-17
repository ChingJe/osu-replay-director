/**
 * The Library category's row for importing beatmap videos: a switch, and under the name whether
 * an import asks about videos (with the way to make it ask again).
 */

import { el } from '../dom.ts';
import { createSwitch } from '../ui/switch.ts';
import type { SettingsContext } from './settings-context.ts';

export function importVideosControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Import beatmap videos',
    checked: ctx.prefs().library.importBeatmapVideos,
    name: 'importBeatmapVideos',
    onChange: (importBeatmapVideos) =>
      ctx.update({ library: { ...ctx.prefs().library, importBeatmapVideos } }),
  });
}

/** "Asked on each import that has videos", or "Not asked" with the link that asks again. */
export function importVideosNote(ctx: SettingsContext): (Node | string)[] {
  if (ctx.prefs().library.askBeatmapVideos) return ['Asked on each import that has videos'];
  const again = el('button', {
    class: 'link-btn',
    text: 'Ask on import again',
    attrs: { type: 'button', 'data-action': 'ask-videos-again' },
  });
  again.addEventListener('click', () => {
    ctx.update({ library: { ...ctx.prefs().library, askBeatmapVideos: true } });
    ctx.refreshRow('import-beatmap-videos');
  });
  return ['Not asked · ', again];
}
