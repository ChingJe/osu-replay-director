import { isGrownFrom } from '../../playback/kept-website.ts';
import type { StudioProject } from '../../project/project.ts';

type ProjectPart = 'edited' | 'measured' | 'found';

const PARTS = ['edited', 'measured', 'found'] as const;

const PART_OF = {
  scenes: 'edited',
  skipIntro: 'edited',
  auto: 'edited',
  timeline: 'edited',
  inOut: 'edited',
  loudness: 'measured',
  media: 'edited',
  layoutPresetId: 'edited',
  madeChanges: 'edited',
  thumbnail: 'edited',
  youtube: 'edited',
  website: 'edited',
  songOffsetMs: 'found',
} satisfies Record<keyof StudioProject, ProjectPart>;

const FIELDS = Object.keys(PART_OF) as (keyof StudioProject)[];

function samePart(part: ProjectPart, a: StudioProject, b: StudioProject): boolean {
  // The kept website data only grows by itself, which is stored as a measure is.
  if (part === 'measured' && a.website !== b.website) return false;
  return FIELDS.every((field) => {
    if (PART_OF[field] !== part) return true;
    if (field === 'website') return isGrownFrom(a.website, b.website);
    return Object.is(a[field], b[field]);
  });
}

export class WrittenParts {
  private readonly last: Record<ProjectPart, StudioProject>;

  /** `file`: what the file has of what `opened` may have found since. */
  constructor(opened: StudioProject, file: Pick<StudioProject, 'songOffsetMs'> = opened) {
    const found = { ...opened, songOffsetMs: file.songOffsetMs };
    this.last = { edited: opened, measured: opened, found };
  }

  wrote(project: StudioProject): void {
    for (const part of PARTS) this.last[part] = project;
  }

  fitted(from: StudioProject, to: StudioProject): void {
    for (const part of PARTS) {
      // A part that was not written yet must stay so, or a change made during a drag is lost.
      if (samePart(part, this.last[part], from)) this.last[part] = to;
    }
  }

  /** Null: all are written. The first of {@link PARTS}, since a write takes the whole project. */
  unwritten(project: StudioProject): ProjectPart | null {
    return PARTS.find((part) => !samePart(part, this.last[part], project)) ?? null;
  }
}
