/**
 * The files a themed time line is written to, at the most clips a time line may have: every clip
 * carries its own theme, so each stored file is larger than it was. A file the application itself
 * can write must pass the size limit it is read back with.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { MAX_PROJECT_BYTES } from '../src/api-projects.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { EDIT_LIMITS, MAX_KEYS_PER_PROPERTY } from '../src/edit/limits.ts';
import { BUILTIN_STYLES, upgradeStoredProject } from '../src/index.ts';
import { archiveProblem } from '../src/layout-presets/archive.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { LAYOUT_PRESET_LIMITS } from '../src/layout-presets/layout-preset.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { PROJECT_ARCHIVE_LIMITS } from '../src/project/archive.ts';

// Parsed JSON, read by field name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of a sample file.
type Json = Record<string, any>;

/** A key of one animated number: what a clip with keys holds per key. */
const key = (n: number): Json => ({ id: `k${n}`, at: n * 10, value: 0.5, curve: [0, 0, 1, 1] });

/** Puts `EDIT_LIMITS.keys` keys on clips, `MAX_KEYS_PER_PROPERTY` to a property. */
function addMostKeys(clips: Json[]): void {
  let left = EDIT_LIMITS.keys;
  for (const clip of clips) {
    if (left <= 0) return;
    const n = Math.min(MAX_KEYS_PER_PROPERTY, left);
    clip.transform.rotation.keys = Array.from({ length: n }, (_, i) => key(i));
    left -= n;
  }
}

describe('a layout preset with as many clips and keys as a time line may have', () => {
  /** 61 tracks of 33 clips: the 2,000 clips of a time line, each with its theme. */
  function fullLayoutPreset() {
    const preset = sampleLayoutPreset('Full');
    const { video } = preset.parts.tracks!;
    const places = video.filter((entry) => 'role' in entry);
    const skip = video.find((entry) => 'clips' in entry && entry.id === 'skip') as Json;
    // Every clip is the largest the sample has (a leaderboard with all its options).
    const biggest = video
      .flatMap((entry) => ('clips' in entry ? (entry.clips as Json[]) : []))
      .reduce((a, b) => (JSON.stringify(b).length > JSON.stringify(a).length ? b : a));
    const crowd = Array.from({ length: 61 }, (_, track) => ({
      ...structuredClone(skip),
      id: `crowd-${track}`,
      group: null,
      clips: Array.from({ length: track < 60 ? 33 : 20 }, (_, n) => ({
        ...structuredClone(biggest),
        id: `crowd-${track}-${n}`,
      })),
    }));
    addMostKeys(crowd.flatMap((track) => track.clips));
    preset.parts = {
      tracks: {
        video: [places[0]!, places[1]!, ...crowd, places[2]!] as never,
        audio: preset.parts.tracks!.audio.filter((entry) => 'role' in entry),
        links: [],
        groups: [],
      },
    };
    preset.assets = [];
    return preset;
  }

  it('is written within the size a layout preset is read with, and packs as an archive', () => {
    const preset = fullLayoutPreset();
    expect(checkLayoutPreset(preset)).toBeNull();
    const json = `${JSON.stringify(preset, null, 2)}\n`;
    const packed = deflateRawSync(Buffer.from(json)).length;
    // A margin of a third for options a style gains later.
    expect(json.length * 1.33).toBeLessThan(LAYOUT_PRESET_LIMITS.jsonBytes);
    const read = readLayoutPresetJson(json);
    expect('error' in read ? read.error : null).toBeNull();
    expect(
      archiveProblem([
        { name: 'layout-preset.json', kind: 'file', size: json.length, packedSize: packed },
      ]),
    ).toBeNull();
  });
});

describe('a project of 0.2.x with as many clips and keys as a time line may have', () => {
  const stored = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./fixtures/v0.2.2/project-stored-by-0-1-0.json', import.meta.url)),
      'utf-8',
    ),
  ) as Json;

  it('is still small enough to be saved and exported after its themes are written', () => {
    const video = stored.timeline.video as Json[];
    const own = video.reduce((sum, track) => sum + track.clips.length, 0);
    const element = video.flatMap((t) => t.clips as Json[]).find((c) => c.kind === 'element')!;
    const added =
      EDIT_LIMITS.clips -
      own -
      (stored.timeline.audio as Json[]).reduce((s, t) => s + t.clips.length, 0);
    const extra = Array.from({ length: added }, (_, n) => ({
      ...structuredClone(element),
      id: `more-${n}`,
      // One after the other on a track: clips of a track do not overlap.
      start: 1_000_000 + n * 10_000,
    }));
    addMostKeys(extra);
    const track = video.find((t) => (t.clips as Json[]).some((c) => c.kind === 'element'))!;
    const before = {
      ...stored,
      timeline: {
        ...stored.timeline,
        video: [
          ...video,
          { ...structuredClone(track), id: 'v-more', clips: extra, transitions: [], group: null },
        ],
      },
    };
    const after = upgradeStoredProject(before, 1, {
      styles: BUILTIN_STYLES,
      accent: '#ff5fa2',
      auto: null,
    }) as Json;
    const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf-8');
    expect(
      editTimelineProblem(after.timeline as EditTimeline, { looks: 'stored', assets: [] }),
    ).toBeNull();
    // At most a third of the limit: a margin for the options and effects a style gains.
    expect(bytes(after) * 3).toBeLessThan(MAX_PROJECT_BYTES);
    expect(bytes(after)).toBeLessThan(PROJECT_ARCHIVE_LIMITS.jsonBytes);
  });
});
