import { shapeOfVersion } from '@ord/core';
import type { ProjectMeta, ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { plural } from '../../text-format.ts';
import { ago } from '../../time-ago.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { formatLength } from '../screen/library-model.ts';
import type { versionTag } from './projects-model.ts';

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

function shapeMark(): HTMLElement {
  return el('span', { class: 'tag tag--shape', text: '9:16', attrs: { 'data-tag': 'vertical' } });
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
  readonly tag: ReturnType<typeof versionTag>;
  readonly art: HTMLElement;
  readonly menu: readonly DropdownItem[];
  onOpen(): void;
}

/** Whose plays a project of several shows, as one text; none for a project of one. */
function playersOf({ players = [] }: ProjectMeta): string[] {
  const named = players.filter((player) => player !== '');
  return named.length === 0 ? [] : [named.join(' and ')];
}

export function versionRow(project: ProjectSummary, options: VersionRow): HTMLElement {
  const meta = project.meta!;
  const { tag } = options;
  const media = plural(meta.mediaCount, 'media item');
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
        shapeOfVersion(project) === 'vertical' ? shapeMark() : null,
        tag === null
          ? null
          : el('span', { class: 'tag', text: tag.text, attrs: { 'data-tag': tag.name } }),
      ]),
      el('span', { class: 'faint', text: [...playersOf(meta), media].join(' · ') }),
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
