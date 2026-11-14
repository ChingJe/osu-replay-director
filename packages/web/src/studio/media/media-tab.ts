/**
 * The library's Media tab: the project's media list and the files it uses (the pictures and
 * videos of its elements, the sound files of its sound clips), each with its kind, its length
 * and how much of the project uses it; a file the library lost is red. A row is dragged onto a
 * track of the timeline, added with its Add button, or taken out of the project (its menu,
 * a right-click, or Delete with the row selected). Files are brought in with "Add file…": the
 * open dialog, then the import panel, which says what each file needs before anything is copied,
 * linked or converted; what arrives is put in the project's media list.
 */

import type { AssetInfo, AssetRef } from '@ord/core';
import {
  assetName,
  hasAsset,
  knownAssets,
  linkStatus,
  mediaLengths,
  onAssetsChanged,
  refreshLinkStatus,
} from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { attachDropdown, openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import type { ToastKind } from '../../messages.ts';
import { addFiles } from './import/add-files.ts';
import { cancelImport, onImportsChanged, runningImports } from './import/import-jobs.ts';
import type { ImportJob } from './import/import-jobs.ts';
import { copyIntoLibrary, relink, removeLink, showFile, useChangedFile } from './media-links.ts';
import { MEDIA_FULL, withMedia } from './media-list.ts';
import { isBeingAdded } from '../library-add.ts';
import type { LibraryItem } from '../library-add.ts';
import { deleteFromLibrary } from './media-delete.ts';
import { importFromLibrary } from './media-import.ts';
import type { DeleteHost } from './media-delete.ts';
import { removeFromProject } from './media-remove.ts';
import { mediaKind, mediaRows, mediaUse, useText } from './media-rows.ts';
import { projectSection } from './project-section.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatLength } from '../../ui/time-format.ts';
import { describeError, formatBytes } from '../../messages.ts';
import type { IconName } from '../../ui/icons.ts';

export interface MediaTabConfig extends Pick<DeleteHost, 'projectId'> {
  readonly state: StudioState;
  readonly files: FileChooser;
  /** How media files are brought in now. */
  prefs(): MediaPrefs;
  /** Keeps changed media prefs (how fast this computer converts). */
  setPrefs(media: MediaPrefs): void;
  /** The player's settings now (the project's own media take their lengths and looks from them). */
  appPrefs(): Prefs;
  /** The settings' ffmpeg row. */
  openSettings(page: 'video'): void;
  toast(message: string, kind?: ToastKind): void;
  /** Draws the library panel again (a job started or ended, a linked file's state changed). */
  refresh(): void;
  /** Puts `item` on the timeline (a button pressed); settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
}

/** A mark on a row: Linked, Copied, Converted, Media offline or Changed. */
function mark(kind: string, label: string, name: IconName, title: string): HTMLElement {
  return el(
    'span',
    { class: `studio-mark studio-mark--${kind}`, attrs: { 'data-mark': kind, title } },
    [icon(name, 'sm'), label],
  );
}

/** What a job is doing, in words: "Converting HEVC HDR MOV → H.264 SDR MP4", "Copying…". */
function jobText(job: ImportJob): string {
  switch (job.stage) {
    case 'queued':
      return 'Waiting…';
    case 'copying':
      return 'Copying…';
    case 'converting':
      return job.label === null || job.label === '' ? 'Converting…' : `Converting ${job.label}`;
    case 'indexing':
      return 'Indexing…';
  }
}

/** How far a job is and what the user can do meanwhile: "12 % · about 1 min left · you can keep editing". */
function jobDetail(job: ImportJob): string {
  const parts: string[] = [];
  if (job.ratio !== null && job.stage !== 'queued') parts.push(`${Math.round(job.ratio * 100)} %`);
  if (job.remainingMs !== null) {
    const seconds = Math.max(1, Math.round(job.remainingMs / 1000));
    parts.push(
      seconds < 60 ? `about ${seconds} s left` : `about ${Math.round(seconds / 60)} min left`,
    );
  }
  parts.push('you can keep editing');
  return parts.join(' · ');
}

/** What the marks on the rows mean (the Media tab's key). */
function legend(): HTMLElement {
  const line = (name: IconName, what: string, text: string): HTMLElement =>
    el('div', { class: 'studio-legend__line' }, [
      icon(name, 'sm'),
      el('span', {}, [el('b', { text: `${what}: ` }), text]),
    ]);
  return el('div', { class: 'studio-legend', attrs: { 'data-media-legend': '' } }, [
    line('link', 'Linked', 'the library points at the original. No disk space used.'),
    line('copy', 'Copied', 'a private copy in the library.'),
    line('repeat', 'Converted', 'made from another format on import.'),
  ]);
}

/** How often the state of the linked files is asked again, ms. */
const LOOK_AGAIN_MS = 5000;

export class MediaTab {
  private readonly config: MediaTabConfig;
  /** The file whose row is selected (Delete takes it out of the project); null for none. */
  private selected: string | null = null;
  /** Whether a row had the keyboard when the tab was last drawn: it gets it back when drawn again. */
  private keyboardInRow = false;

  /** Stops what the tab listens to and looks at. */
  private stop: (() => void) | null = null;

  constructor(config: MediaTabConfig) {
    this.config = config;
  }

  /**
   * Starts looking after the linked files and the imports under way: the state of the linked
   * files is asked again when the window gets the focus and every few seconds (a drive that was
   * unplugged shows at once), and a job's bar moves as the main process reports.
   */
  start(): void {
    if (this.stop !== null) return;
    const again = (): void => void refreshLinkStatus();
    window.addEventListener('focus', again);
    const timer = setInterval(again, LOOK_AGAIN_MS);
    const stopAssets = onAssetsChanged(() => this.config.refresh());
    const stopJobs = onImportsChanged((change) => {
      if (change === 'list') this.config.refresh();
      else this.paintJobs();
    });
    this.stop = () => {
      window.removeEventListener('focus', again);
      clearInterval(timer);
      stopAssets();
      stopJobs();
    };
  }

  /** Stops what `start` began. */
  destroy(): void {
    this.stop?.();
    this.stop = null;
  }

  /** The button that opens the import panel for the files the user chooses. */
  private addFileButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-add': 'file' },
    });
    button.append(icon('plus', 'sm'), 'Add file…');
    button.addEventListener('click', () => {
      button.disabled = true;
      // `addFiles` tells the user of its own failures and never rejects.
      void addFiles({
        prefs: () => this.config.prefs(),
        toast: (message, kind) => this.config.toast(message, kind),
        openSettings: () => this.config.openSettings('video'),
        addToProject: (asset) => this.putInProject(asset),
        convertSpeed: (speed) =>
          this.config.setPrefs({ ...this.config.prefs(), convertSpeed: speed }),
      }).finally(() => {
        button.disabled = false;
      });
    });
    return button;
  }

  /** Puts a file the library just got in the project's media list, as one step. */
  private putInProject(asset: AssetInfo): void {
    const base = this.config.state.committed;
    const media = withMedia(base.media, [
      { sha256: asset.sha256, type: asset.type, name: asset.name },
    ]);
    if (media === null) {
      this.config.toast(MEDIA_FULL, 'error');
      return;
    }
    if (media.length === base.media.length) return;
    this.config.state.commit({ media }, `Add ${asset.name} to the project`, false);
  }

  /** The button that opens the library's files to put some in the project. */
  private importButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-import': '' },
    });
    button.append(icon('link', 'sm'), 'Library…');
    button.addEventListener('click', () => void importFromLibrary(this.config));
    return button;
  }

  /** What a row's menu offers for `asset`; a file the library cannot use now cannot be added or deleted from it. */
  private menuOf(asset: AssetRef, item: LibraryItem, missing: boolean): DropdownItem[] {
    const known = knownAssets().get(asset.sha256);
    const linked = known?.linked === true;
    const state = linkStatus(asset.sha256)?.state ?? 'ok';
    const items: DropdownItem[] = [
      {
        name: 'add',
        label: 'Add to timeline at the playhead',
        icon: 'plus',
        disabled: missing || isBeingAdded(item),
        run: () => void this.config.add(item),
      },
    ];
    if (linked) {
      // A file that is there as linked is not relinked: what the page loaded of it would no longer fit.
      if (state !== 'ok') {
        items.push({
          name: 'relink',
          label: 'Relink…',
          icon: 'link',
          run: () => void relink(this.config, asset.sha256, asset.name),
        });
      }
      if (state === 'ok' && known?.copied !== true) {
        items.push({
          name: 'copy',
          label: 'Copy into library',
          icon: 'copy',
          run: () => void copyIntoLibrary(this.config, asset.sha256, asset.name),
        });
      }
    }
    if (known !== undefined) {
      items.push({
        name: 'show',
        label:
          linked && known.copied !== true ? 'Show original in folder' : 'Show in library folder',
        icon: 'folder-open',
        run: () => void showFile(this.config, asset.sha256),
      });
    }
    items.push({
      name: 'remove',
      label: 'Remove from project',
      icon: 'x',
      note: 'Del',
      run: () => void removeFromProject(this.config.state, asset),
    });
    if (linked) {
      items.push({
        name: 'remove-link',
        label: 'Remove link…',
        icon: 'unlink',
        danger: true,
        run: () => void removeLink(this.config, asset.sha256, asset.name),
      });
    } else if (!missing) {
      items.push({
        name: 'delete',
        label: 'Delete file from library…',
        icon: 'trash-2',
        danger: true,
        run: () => void deleteFromLibrary(this.config, asset),
      });
    }
    return items;
  }

  /** The marks of a file: Linked or Copied, and Converted (hover shows what it was converted from). */
  private marks(asset: AssetRef): HTMLElement[] {
    const known = knownAssets().get(asset.sha256);
    if (known === undefined) return [];
    const marks: HTMLElement[] = [];
    if (known.linked === true && known.copied !== true) {
      marks.push(
        mark(
          'linked',
          'Linked',
          'link',
          'The library points to the original file; nothing is copied.',
        ),
      );
    } else {
      marks.push(mark('copied', 'Copied', 'copy', 'A private copy kept in the library.'));
    }
    if (known.converted !== undefined) {
      marks.push(
        mark('converted', 'Converted', 'repeat', `Made from another format: ${known.converted}`),
      );
    }
    const status = linkStatus(asset.sha256);
    if (status?.state === 'offline')
      marks.push(mark('offline', 'Media offline', 'unlink', status.note ?? ''));
    if (status?.state === 'changed')
      marks.push(mark('changed', 'Changed', 'triangle-alert', status.note ?? ''));
    return marks;
  }

  /** What a linked file that is not there as linked says, and what to do about it. */
  private trouble(asset: AssetRef): HTMLElement | null {
    const status = linkStatus(asset.sha256);
    if (status === null || status.state === 'ok') return null;
    const relinkButton = el('button', {
      class: 'btn btn--sm',
      text: 'Relink…',
      attrs: { type: 'button', 'data-media-relink': asset.sha256 },
    });
    relinkButton.addEventListener(
      'click',
      () => void relink(this.config, asset.sha256, asset.name),
    );
    const buttons: HTMLElement[] = [];
    if (status.state === 'changed') {
      const use = el('button', {
        class: 'btn btn--sm btn--warning',
        text: 'Use the changed file',
        attrs: { type: 'button', 'data-media-accept': asset.sha256 },
      });
      use.addEventListener(
        'click',
        () => void useChangedFile(this.config, asset.sha256, asset.name),
      );
      buttons.push(use);
    }
    buttons.push(relinkButton);
    return el(
      'div',
      {
        class: `studio-media__trouble studio-media__trouble--${status.state}`,
        attrs: { 'data-trouble': status.state },
      },
      [
        el('span', {
          class: 'studio-media__note',
          text:
            status.state === 'offline'
              ? `${status.note ?? 'The original is not there.'}${status.displayPath === null ? '' : ` The original was at ${status.displayPath}`}`
              : (status.note ?? ''),
        }),
        el('div', { class: 'studio-media__buttons' }, buttons),
      ],
    );
  }

  /** One file of the project. */
  private row(asset: AssetRef): HTMLElement {
    const { files } = this.config;
    const missing = !hasAsset(asset.sha256);
    const known = knownAssets().get(asset.sha256);
    const item: LibraryItem = { kind: 'file', sha256: asset.sha256 };
    const sound = mediaKind(asset.type) === 'Sound';
    const length = mediaLengths().get(asset.sha256);
    const status = linkStatus(asset.sha256);
    const troubled = status !== null && status.state !== 'ok';
    const thumb = el('div', { class: 'studio-file__thumb', attrs: { 'aria-hidden': 'true' } });
    if (!missing) thumb.append(files.thumbnail(asset.sha256));
    const kind = known === undefined ? 'Missing' : mediaKind(asset.type);
    const detail = [
      kind,
      length === undefined ? null : formatLength(length),
      known === undefined ? null : formatBytes(known.bytes),
      status !== null && !status.indexed ? 'Indexing…' : null,
      useText(mediaUse(this.config.state.project, asset.sha256)),
    ]
      .filter((part) => part !== null)
      .join(' · ');
    const add = el('button', {
      class: 'btn btn--sm btn--ghost studio-media__add',
      text: 'Add',
      attrs: {
        type: 'button',
        'data-media-use': asset.sha256,
        ...(missing || isBeingAdded(item) ? { disabled: '' } : {}),
      },
    });
    add.addEventListener('click', () => {
      // A sound is read for its length first: Add is off until the clip is made.
      add.disabled = true;
      void this.config.add(item).finally(() => {
        add.disabled = missing;
      });
    });
    const more = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-media__more',
        attrs: { type: 'button', 'aria-label': `Menu of ${asset.name}`, 'data-media-menu': '' },
      },
      [icon('ellipsis', 'sm')],
    );
    attachDropdown(more, this.menuOf(asset, item, missing), `media:${asset.sha256}`);
    const chips = this.marks(asset);
    const body = el('div', { class: 'studio-media__body' }, [
      el('span', { class: 'studio-media__name', text: assetName(asset.sha256) }),
      el('span', { class: 'studio-media__detail', text: detail }),
      chips.length === 0 ? null : el('span', { class: 'studio-media__chips' }, chips),
      known === undefined
        ? el('span', { class: 'studio-media__offline', attrs: { 'data-offline': '' } }, [
            el('b', { text: 'Media offline' }),
            ' Restore it from the system trash, or replace it from a clip’s panel.',
          ])
        : this.trouble(asset),
    ]);
    const row = el(
      'div',
      {
        class: 'studio-media',
        attrs: {
          'data-media': asset.sha256,
          'data-missing': String(missing),
          'data-state': troubled ? status.state : 'ok',
          'data-kind': sound ? 'sound' : kind.toLowerCase(),
          'data-selected': String(this.selected === asset.sha256),
          tabindex: '0',
        },
      },
      [thumb, body, add, more],
    );
    row.addEventListener('click', (event) => {
      // The row's own buttons act by themselves.
      if ((event.target as Element).closest('button') !== null) return;
      this.select(asset.sha256, row);
    });
    row.addEventListener('focus', () => {
      this.selected = asset.sha256;
      this.mark(row);
    });
    row.addEventListener('keydown', (event) => {
      if (event.target !== row || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
      event.preventDefault();
      event.stopPropagation();
      void removeFromProject(this.config.state, asset);
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.select(asset.sha256, row);
      openContextMenu(this.menuOf(asset, item, missing), event.clientX, event.clientY, row);
    });
    if (!missing) this.config.draggable(row, item);
    return row;
  }

  /** The row of an import under way: its name, what it is doing, a bar and Cancel. */
  private jobRow(job: ImportJob): HTMLElement {
    const cancel = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm',
        attrs: {
          type: 'button',
          'aria-label': `Cancel the import of ${job.name}`,
          title: 'Cancel the import',
          'data-media-cancel': job.jobId,
        },
      },
      [icon('x', 'sm')],
    );
    cancel.addEventListener('click', () => {
      cancel.disabled = true;
      // A cancel that could not be asked for leaves the job running: the button works again.
      void cancelImport(job.jobId).catch((error: unknown) => {
        cancel.disabled = false;
        this.config.toast(describeError(error), 'error');
      });
    });
    return el(
      'div',
      {
        class: 'studio-media studio-media--job',
        attrs: { 'data-job': job.jobId, 'data-stage': job.stage },
      },
      [
        el('div', { class: 'studio-file__thumb', attrs: { 'aria-hidden': 'true' } }),
        el('div', { class: 'studio-media__body' }, [
          el('span', { class: 'studio-media__name', text: job.name }),
          el('span', { class: 'studio-media__detail', attrs: { 'data-job-text': '' } }),
          el('span', { class: 'studio-media__bar' }, [el('i', { attrs: { 'data-job-bar': '' } })]),
          el('span', { class: 'studio-media__detail', attrs: { 'data-job-detail': '' } }),
        ]),
        cancel,
      ],
    );
  }

  /** Writes how far each job row is (without drawing the panel again). */
  private paintJobs(): void {
    for (const job of runningImports()) {
      const row = document.querySelector(`[data-job="${job.jobId}"]`);
      if (row === null) continue;
      row.setAttribute('data-stage', job.stage);
      const text = row.querySelector('[data-job-text]');
      if (text !== null) text.textContent = jobText(job);
      const detail = row.querySelector('[data-job-detail]');
      if (detail !== null) detail.textContent = jobDetail(job);
      const bar = row.querySelector<HTMLElement>('[data-job-bar]');
      if (bar !== null)
        bar.style.width = job.ratio === null ? '0%' : `${Math.round(job.ratio * 100)}%`;
    }
  }

  /** Selects the row of `sha256` (the keyboard goes to it, so that Delete acts on it). */
  private select(sha256: string, row: HTMLElement): void {
    this.selected = sha256;
    this.mark(row);
    row.focus();
  }

  /** Shows `row` as the selected one. */
  private mark(row: HTMLElement): void {
    const list = row.parentElement;
    for (const other of list?.querySelectorAll('[data-media]') ?? []) {
      other.setAttribute('data-selected', String(other === row));
    }
  }

  /** The tab's content for the project now. */
  render(): HTMLElement[] {
    const { state } = this.config;
    const assets = mediaRows(state.project, knownAssets(), assetName);
    // A selection of a file that is gone from the list is none.
    if (this.selected !== null && !assets.some((asset) => asset.sha256 === this.selected)) {
      this.selected = null;
    }
    this.keyboardInRow = document.activeElement?.closest('[data-media]') != null;
    const jobs = runningImports().map((job) => this.jobRow(job));
    if (jobs.length > 0) queueMicrotask(() => this.paintJobs());
    const rows = assets.map((asset) => this.row(asset));
    if (this.keyboardInRow) {
      // The panel is drawn again whenever the project changes; the keyboard stays where it was.
      queueMicrotask(() => {
        const selected = rows.find((row) => row.dataset.media === this.selected);
        if (selected?.isConnected === true && !selected.contains(document.activeElement)) {
          selected.focus();
        }
      });
    }
    return [
      ...projectSection({
        state,
        prefs: () => this.config.appPrefs(),
        add: (item) => this.config.add(item),
        draggable: (node, item) => this.config.draggable(node, item),
      }),
      el('div', { class: 'studio-sec studio-media__head' }, [
        el('span', { text: 'Imported' }),
        el('span', {
          class: 'studio-media__sub',
          text: `${assets.length} file${assets.length === 1 ? '' : 's'}`,
          attrs: { 'data-media-count': String(assets.length) },
        }),
        this.addFileButton(),
        this.importButton(),
      ]),
      ...jobs,
      ...(assets.length > 0
        ? rows
        : [
            el('p', {
              class: 'studio-empty',
              text: 'No pictures, videos or sounds yet. Add one with Add file….',
            }),
          ]),
      legend(),
      el('p', {
        class: 'studio-note',
        text: 'Drag a row onto a track of the timeline, or press Add: it goes at the playhead on a free track of the same kind, or opens a new one, and never covers a clip. Select a file and press Del to remove it from the project. Replace a file from the panel of its clip.',
      }),
    ];
  }
}
