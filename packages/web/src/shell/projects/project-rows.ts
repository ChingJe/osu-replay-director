/** The rows of the Projects tab: a version, and a file that cannot be read. */

import type { ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { plural } from '../../text-format.ts';
import { ago } from '../../time-ago.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { formatLength } from '../screen/library-model.ts';

/** A box of the list, with the space around it that ticks it too; `mark` is an attribute to find it by. */
export function pickBox(mark: string, label: string, tabStop: boolean): HTMLElement {
  return el('label', { class: 'project-pick', attrs: { role: 'gridcell' } }, [
    el('input', {
      attrs: {
        type: 'checkbox',
        'aria-label': label,
        [mark]: '',
        ...(tabStop ? {} : { tabindex: '-1' }),
      },
    }),
  ]);
}

function menuCell(project: ProjectSummary, items: readonly DropdownItem[]): HTMLElement {
  const button = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': 'Version actions', 'data-action': 'project-menu' },
  });
  button.append(icon('ellipsis'));
  attachDropdown(button, items, `project:${project.id}`);
  return el('span', { attrs: { role: 'gridcell' } }, [button]);
}

function rowOf(
  project: ProjectSummary,
  className: string,
  state: string,
  cells: HTMLElement[],
): HTMLElement {
  return el(
    'div',
    {
      class: className,
      attrs: {
        role: 'row',
        tabindex: '-1',
        'data-project': project.id,
        'data-focus-key': project.id,
        'data-state': state,
      },
    },
    cells,
  );
}

export interface VersionRow {
  readonly state: 'ready' | 'damaged' | 'missing';
  /** It is the one of several versions that was saved last. */
  readonly last: boolean;
  readonly art: HTMLElement;
  readonly menu: readonly DropdownItem[];
  onOpen(): void;
}

export function versionRow(project: ProjectSummary, options: VersionRow): HTMLElement {
  const meta = project.meta!;
  const open = el(
    'button',
    { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'open-project' } },
    [icon('play', 'solid'), 'Open'],
  );
  open.addEventListener('click', () => options.onOpen());
  open.disabled = options.state !== 'ready';
  return rowOf(project, 'project-row', options.state, [
    pickBox('data-project-check', `Select ${meta.name}`, false),
    options.art,
    el('span', { class: 'project-row__title', attrs: { role: 'gridcell' } }, [
      el('span', { class: 'project-row__name' }, [
        el('b', { text: meta.name }),
        options.last
          ? el('span', {
              class: 'tag',
              text: 'Last edited · opens by default',
              attrs: { 'data-tag': 'last-edited' },
            })
          : null,
      ]),
      el('span', { class: 'faint', text: plural(meta.mediaCount, 'media item') }),
    ]),
    el('span', {
      class: 'project-row__date',
      text: ago(project.modifiedAt, Date.now()),
      attrs: { role: 'gridcell', 'data-tip': formatReplayDate(project.modifiedAt) },
    }),
    el('span', {
      class: 'project-row__length',
      text: formatLength(meta.durationMs),
      attrs: { role: 'gridcell' },
    }),
    el('span', { attrs: { role: 'gridcell' } }, [open]),
    menuCell(project, options.menu),
  ]);
}

export function unreadableRow(project: ProjectSummary, menu: readonly DropdownItem[]): HTMLElement {
  return rowOf(project, 'project-row project-row--unreadable', 'damaged', [
    pickBox('data-project-check', `Select ${project.id}.json, which cannot be read`, false),
    el('span'),
    el('span', { class: 'project-row__title', attrs: { role: 'gridcell' } }, [
      el('b', { text: '(unreadable project)' }),
      el('span', { class: 'badge badge--danger' }, [icon('triangle-alert'), 'Unreadable']),
    ]),
    el('span', {
      class: 'project-row__date',
      text: ago(project.modifiedAt, Date.now()),
      attrs: { role: 'gridcell' },
    }),
    el('span', { class: 'project-row__length' }),
    el('span'),
    menuCell(project, menu),
  ]);
}
