import { madeByNewer } from '@ord/core';
import type { NewerLayoutPreset } from '@ord/core';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';

/** The rows of the presets that are there but cannot be read: what they are, and nothing to press. */
export function newerPresetRows(newer: readonly NewerLayoutPreset[]): HTMLElement[] {
  return newer.map(({ id, name, problem }) =>
    el('div', { class: 'studio-newer-preset', attrs: { 'data-newer-preset': id } }, [
      icon('triangle-alert', 'sm'),
      el('div', { class: 'studio-layout-preset__text' }, [
        el('span', { class: 'studio-layout-preset__name', text: name ?? `${id}.json` }),
        el('span', {
          class: 'studio-layout-preset__desc',
          text: problem ?? madeByNewer('This layout preset'),
        }),
      ]),
    ]),
  );
}
