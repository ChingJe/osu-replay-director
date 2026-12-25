// What the tests of following a look in the page share: the main process's side of one look folder
// (its versions, what it shows, what the page said it applied), the port that talks to it, and a
// studio state over a project drawn in the folder's first version.
import { createHash } from 'node:crypto';
import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { elementClipsOf, onePlay } from '@ord/core/edit';
import type { EditTimeline, ElementClip, VideoClip } from '@ord/core/edit';
import {
  PLACES,
  draftId,
  givenBy,
  layoutOf,
  projectIn,
  versionOf,
} from '../../../test-support/look-follow-fixtures.ts';
import type { Place, Version, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { IpcCallError } from '../src/ipc.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { FACTS, SKIN_LOOK, STYLE_CONTEXT } from './project-fixtures.ts';

export const LOOK_LINK = 'c'.repeat(32);

/** The layout text a version of the fixtures writes, as the folder holds it. */
const layoutText = (version: Version): string =>
  `${JSON.stringify(layoutOf(version.spec.layout), null, 2)}\n`;
const shaOf = (text: string): string => createHash('sha256').update(text).digest('hex');

let folders = 0;

/** The main process's side of a watched look folder; each has ids of its own (drafts are kept for the life of the page). */
export class LookFolder {
  /** Hex digits that tell this folder's drafts from every other's. */
  readonly tag = (++folders).toString(16).padStart(6, '0');

  readonly versions: Version[] = [];
  readonly packs = new Map<string, InstalledStylePack>();
  /** The links the page stopped. */
  readonly stopped: string[] = [];
  shown = 0;
  revision = 0;
  applied: StyleFolderState['applied'] = null;
  /** Drafts of an earlier run that the folder still names in its families, by place. */
  carried: Record<string, string[]> = {};
  /** What the page said it applied before: named again by its number and hash when it is not listed. */
  private readonly before: NonNullable<StyleFolderState['applied']>[] = [];
  /** The numbers `applied` was told, in order. */
  readonly told: number[] = [];
  /** The places given that came with each of them. */
  readonly toldGiven: string[][] = [];

  /** Makes a new version from `spec` and shows it. */
  save(spec: VersionSpec): Version {
    const version = versionOf(this.tag, this.versions.length + 1, spec);
    this.versions.push(version);
    for (const place of PLACES) {
      const own = version.styles[place];
      this.packs.set(own.manifest.id, {
        sha256: own.sha256,
        manifest: own.manifest,
        needs: [...own.needs],
      });
    }
    this.shown = version.n;
    this.revision++;
    return version;
  }

  show(number: number): void {
    this.shown = number;
    this.revision++;
  }

  /**
   * What the main process holds once the page said it applied version `number`: with the places
   * given (those of the version's tracks when not said) added to those given before.
   */
  appliedAs(number: number, given?: readonly string[]): NonNullable<StyleFolderState['applied']> {
    const version = this.version(number);
    const text = layoutText(version);
    return {
      number,
      sha256: shaOf(text),
      layout: text,
      styles: Object.fromEntries(PLACES.map((place) => [place, draftId(this.tag, place, number)])),
      given: [...new Set([...(this.applied?.given ?? []), ...(given ?? givenBy(version))])],
    };
  }

  /** Takes that the page applied version `number` whose `layout.json` has the hash `sha256`. */
  take(number: number, given: readonly string[], sha256?: string): void {
    const listed = this.versions.some(
      (version) =>
        version.n === number && (sha256 === undefined || shaOf(layoutText(version)) === sha256),
    );
    const known = listed
      ? this.appliedAs(number, given)
      : this.before.find((had) => had.number === number && had.sha256 === sha256);
    if (known === undefined) throw new IpcCallError('BAD_REQUEST', 'That version is not listed.');
    if (this.applied !== null) this.before.push(this.applied);
    this.applied = known;
    this.revision++;
  }

  /** The folder in a later run: only `version` is listed, and the record of what was applied is read. */
  restarted(version: VersionSpec): LookFolder {
    const next = new LookFolder();
    for (const [id, pack] of this.packs) next.packs.set(id, pack);
    next.applied = this.applied;
    for (const [place, id] of Object.entries(this.applied?.styles ?? {}))
      next.carried[place] = [id];
    next.save(version);
    return next;
  }

  version(number: number): Version {
    return this.versions.find((version) => version.n === number)!;
  }

  /** The id of the draft of `place` in version `number`. */
  draft(place: Place, number: number): string {
    return draftId(this.tag, place, number);
  }

  get state(): StyleFolderState {
    const text = layoutText(this.version(this.shown));
    return {
      link: LOOK_LINK,
      name: 'my-look',
      kind: 'look',
      type: null,
      revision: this.revision,
      versions: this.versions.map((version) => ({
        number: version.n,
        styles: Object.fromEntries(
          PLACES.map((place) => [place, draftId(this.tag, place, version.n)]),
        ),
        layout: shaOf(layoutText(version)),
      })),
      shown: this.shown,
      families: Object.fromEntries(
        PLACES.map((place) => [
          place,
          [
            ...(this.carried[place] ?? []),
            ...this.versions.map((version) => draftId(this.tag, place, version.n)),
          ],
        ]),
      ),
      problems: [],
      omitted: 0,
      shownLayout: text,
      applied: this.applied,
    };
  }
}

/** The port a follower talks to the folder through; `held` makes `drafts` wait until released. */
export function lookPort(folder: LookFolder) {
  let listener: ((state: StyleFolderState) => void) | null = null;
  const control = {
    failApplied: false,
    holdDrafts: null as Promise<void> | null,
    /** Whether `follow` answers with the folder (a link the project had); not for a folder opened later. */
    known: true,
  };
  const port: StyleLinksPort = {
    // The folder belongs to the project `p1`; any other has no link.
    follow: async (project) => (project === 'p1' && control.known ? [folder.state] : []),
    drafts: async (except, want) => {
      await control.holdDrafts;
      return [...folder.packs.values()].filter(
        (pack) =>
          !except.includes(pack.manifest.id) &&
          (want === undefined || want.includes(pack.manifest.id)),
      );
    },
    show: async (_link, number) => {
      folder.show(number);
      return folder.state;
    },
    applied: async (_link, number, given, sha256) => {
      if (control.failApplied) throw new Error('not kept');
      folder.told.push(number);
      folder.toldGiven.push(given);
      folder.take(number, given, sha256);
      return folder.state;
    },
    useVersion: async () => ({ status: 'unsaved' }),
    stop: async (link) => {
      folder.stopped.push(link);
    },
    onChanged: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  };
  return { port, control, emit: (state: StyleFolderState) => listener?.(state) };
}

/** The studio project drawn in `version`, as the page holds it. */
export function studioProjectIn(version: Version): StudioProject {
  const made = projectIn(version);
  return {
    ...SKIN_LOOK,
    scenes: made.scenes as StudioProject['scenes'],
    timeline: made.timeline,
    inOut: { in: null, out: null },
    loudness: null,
    media: [],
    layoutPresetId: null,
    thumbnail: made.thumbnail,
    youtube: {} as StudioProject['youtube'],
  };
}

/** A studio state over `project` whose edits read the styles the page has now. */
export function studioState(project: StudioProject): StudioState {
  return new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    styles: currentStyles(),
    facts: onePlay(FACTS),
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
}

/** The element clip of `type` (the first), the results card, and the clips by id of the project `state` shows. */
export const comboOf = (project: StudioProject): ElementClip =>
  elementClipsOf(project.timeline).find((clip) => clip.type === 'combo')!;
export const ppOf = (project: StudioProject): ElementClip =>
  elementClipsOf(project.timeline).find((clip) => clip.type === 'pp')!;

/** Makes the committed project's clip `id` the clip `change` gives, as a step of the person's. */
export function editClip(
  state: StudioState,
  id: string,
  change: (clip: ElementClip) => ElementClip,
  label = 'Edit',
): void {
  const { timeline } = state.committed;
  const video = timeline.video.map((track) => ({
    ...track,
    clips: track.clips.map((clip): VideoClip =>
      clip.id === id ? change(clip as ElementClip) : clip,
    ),
  }));
  state.commit({ timeline: { ...timeline, video } as EditTimeline }, label);
}

export type { Place };
