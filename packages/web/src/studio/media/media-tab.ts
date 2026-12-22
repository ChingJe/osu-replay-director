/**
 * The library's Media tab: the project's media list and the files it uses (the pictures and
 * videos of its elements, the sound files of its sound clips), each with its kind, its length
 * and how much of the project uses it; a file the library lost is red. A row is dragged onto a
 * track of the timeline, added with its Add button, or taken out of the project (its menu,
 * a right-click, or Delete with the row selected). Files are brought in with "Add file…": the
 * open dialog, then the import panel, which says what each file needs before anything is copied,
 * linked or converted; what arrives is put in the project's media list.
 */

import type { AssetRef } from '@ord/core';
import type { ProjectMediaParams } from '@ord/core/edit';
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
import { cancelImport, onImportsChanged, runningImports } from '../../assets/import-jobs.ts';
import type { ImportJob } from '../../assets/import-jobs.ts';
import { copyIntoLibrary, relink, removeLink, showFile, useChangedFile } from './media-links.ts';
import { LaterEdit } from '../../project/later-edit.ts';
import { putInProjectLater } from '../../project/media-list.ts';
import { isBeingAdded } from '../library/library-add.ts';
import type { LibraryItem } from '../library/library-add.ts';
import { deleteFromLibrary } from './media-delete.ts';
import { openMediaLibrary } from '../media-library/media-library-window.ts';
import type { RemovalProject } from './library-removal.ts';
import { removeFromProject } from './media-remove.ts';
import { mediaKind, mediaRows, projectUseText } from './media-rows.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { projectSection } from './project-section.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatLength } from '../../ui/time-format.ts';
import { describeError } from '../../messages.ts';
import { formatBytes } from '../../text-format.ts';
import type { IconName } from '../../ui/icons.ts';

export interface MediaTabConfig extends Pick<RemovalProject, 'projectId'> {
  readonly state: StudioState;
  /** Where the folded sections are kept. */
  readonly bins: BinState;
  readonly files: FileChooser;
  /** How media files are brought in now. */
  prefs(): MediaPrefs;
  /** What a clip of the project's own media starts with now (its length, its look). */
  projectParams(): ProjectMediaParams;
  /** The settings' ffmpeg row. */
  openSettings(page: 'video'): void;
  toast(message: string, kind?: ToastKind): void;
  /** Draws the library panel again (a job started or ended, a linked file's state changed). */
  refresh(): void;
  /** Puts `item` on the timeline (a button pressed); settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
  /** The beatmap's video: the Project section lists it when there is one. */
  readonly beatmapVideo: BeatmapVideoFile;
  /** Brings the beatmap's video in and puts it on the timeline; says why when it cannot. */
  addBeatmapVideo(file: Extract<BeatmapVideoFile, { kind: 'found' }>): Promise<void>;
}

/** A mark on a row: Linked, Copied, Converted, Media offline or Changed. */
function mark(kind: string, label: string, name: IconName, title: string): HTMLElement {
  return el(
    'span',
    { class: `studio-mark studio-mark--${kind}`, attrs: { 'data-mark': kind, 'data-tip': title } },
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

/** How often the state of the linked files is asked again, ms. */
const LOOK_AGAIN_MS = 5000;

/** How long a new row stands out, ms (`media.css`). */
const ARRIVED_MS = 1600;

export class MediaTab {
  private readonly config: MediaTabConfig;
  /** The file whose row is selected (Delete takes it out of the project); null for none. */
  private selected: string | null = null;
  /** Whether a row had the keyboard when the tab was last drawn: it gets it back when drawn again. */
  private keyboardInRow = false;

  /** The file whose row stands out as new, and since when (null: not drawn yet). */
  private arrived: { readonly sha256: string; drawnAt: number | null } | null = null;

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
      attrs: {
        type: 'button',
        'data-media-add': 'file',
        'data-tip': 'Import a picture, video or sound from disk',
      },
    });
    button.append(icon('plus', 'sm'), 'Add file…');
    button.addEventListener('click', () => {
      button.disabled = true;
      const work = new LaterEdit(this.config.state);
      // `addFiles` tells the user of its own failures and never rejects.
      void addFiles({
        prefs: () => this.config.prefs(),
        toast: (message, kind) => this.config.toast(message, kind),
        openSettings: () => this.config.openSettings('video'),
        addToProject: (asset) =>
          putInProjectLater(work, asset, (message, kind) => this.config.toast(message, kind)),
      }).finally(() => {
        button.disabled = false;
      });
    });
    return button;
  }

  /** The button that opens the library's files to put some in the project. */
  private importButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: {
        type: 'button',
        'data-media-import': '',
        'data-tip': 'Manage the files of the media library and add them to this project',
      },
    });
    button.append('Library…');
    button.addEventListener('click', () => void openMediaLibrary({ project: this.config }));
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
        run: () => void removeLink(this.config, this.config, asset.sha256, asset.name),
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
      known?.beatmapVideo === undefined ? null : `from ${known.beatmapVideo.source}`,
      length === undefined ? null : formatLength(length),
      known === undefined ? null : formatBytes(known.bytes),
      status !== null && !status.indexed ? 'Indexing…' : null,
      projectUseText(this.config.state.project, asset.sha256),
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
          'data-focus-key': asset.sha256,
          'data-missing': String(missing),
          'data-state': troubled ? status.state : 'ok',
          'data-kind': sound ? 'sound' : kind.toLowerCase(),
          'data-selected': String(this.selected === asset.sha256),
          'data-tip': 'Drag onto a track, or press Add to put it at the playhead',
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
    this.showArrived(row, asset.sha256);
    return row;
  }

  /** The row of the file `sha256` stands out for a moment once it is drawn. */
  markArrived(sha256: string): void {
    this.arrived = { sha256, drawnAt: null };
  }

  /** The panel is drawn again at any time: a row that is new goes on from where it was. */
  private showArrived(row: HTMLElement, sha256: string): void {
    const { arrived } = this;
    if (arrived?.sha256 !== sha256) return;
    const now = performance.now();
    if (arrived.drawnAt === null) {
      arrived.drawnAt = now;
      requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }));
    }
    const shown = now - arrived.drawnAt;
    if (shown >= ARRIVED_MS) {
      this.arrived = null;
      return;
    }
    row.classList.add('is-new');
    row.style.animationDelay = `-${Math.round(shown)}ms`;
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

  /**
   * Makes the file `sha256` the selected row and scrolls it into view (a clip's "Reveal in
   * Media"). The keyboard stays where it is, so that Delete still acts on the timeline.
   */
  reveal(sha256: string): void {
    this.selected = sha256;
    // The row is in a section the user may have folded: open it.
    const beatmapVideo = knownAssets().get(sha256)?.beatmapVideo !== undefined;
    this.config.bins.setOpen(beatmapVideo ? 'media-beatmap-videos' : 'media-imported', true);
    this.config.refresh();
    const row = [...document.querySelectorAll<HTMLElement>('[data-media]')].find(
      (node) => node.dataset.media === sha256,
    );
    if (row === undefined) {
      this.config.toast('That file is not in the Media list', 'info');
      return;
    }
    this.mark(row);
    row.scrollIntoView({ block: 'nearest' });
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
    const listed = mediaRows(state.project, knownAssets(), assetName);
    // A beatmap's video has its own section, next to the files the user brought.
    const isBeatmapVideo = (asset: AssetRef): boolean =>
      knownAssets().get(asset.sha256)?.beatmapVideo !== undefined;
    const assets = listed.filter((asset) => !isBeatmapVideo(asset));
    const videos = listed.filter(isBeatmapVideo);
    // A selection of a file that is gone from the list is none.
    if (this.selected !== null && !listed.some((asset) => asset.sha256 === this.selected)) {
      this.selected = null;
    }
    this.keyboardInRow = document.activeElement?.closest('[data-media]') != null;
    const jobs = runningImports().map((job) => this.jobRow(job));
    if (jobs.length > 0) queueMicrotask(() => this.paintJobs());
    const rows = assets.map((asset) => this.row(asset));
    const videoRows = videos.map((asset) => this.row(asset));
    if (this.keyboardInRow) {
      // The panel is drawn again whenever the project changes; the keyboard stays where it was.
      queueMicrotask(() => {
        const selected = [...rows, ...videoRows].find((row) => row.dataset.media === this.selected);
        if (selected?.isConnected === true && !selected.contains(document.activeElement)) {
          selected.focus();
        }
      });
    }
    return [
      ...bin(
        this.config.bins,
        {
          id: 'media-imported',
          title: 'Imported',
          count: assets.length,
          actions: [this.addFileButton(), this.importButton()],
        },
        [
          ...jobs,
          ...(assets.length > 0
            ? rows
            : [
                el('p', {
                  class: 'studio-empty',
                  text: 'No pictures, videos or sounds yet.',
                }),
              ]),
        ],
      ),
      ...(videos.length === 0
        ? []
        : bin(
            this.config.bins,
            { id: 'media-beatmap-videos', title: 'Beatmap videos', count: videos.length },
            videoRows,
          )),
      ...projectSection({
        state,
        bins: this.config.bins,
        params: () => this.config.projectParams(),
        add: (item) => this.config.add(item),
        draggable: (node, item) => this.config.draggable(node, item),
        beatmapVideo: this.config.beatmapVideo,
        addBeatmapVideo: (file) => this.config.addBeatmapVideo(file),
      }),
    ];
  }
}
