/** The first line of a project file: what listing the projects reads, and what a save checks. */

import type { FileHandle } from 'node:fs/promises';
import { open } from 'node:fs/promises';
import {
  PROJECT_FORMAT,
  checkProjectMeta,
  isLaterVersion,
  isProjectId,
  playsOfNewerMeta,
} from '@ord/core';
import type { FrameShape, ProjectMeta, ProjectPlay } from '@ord/core';
import { storedShapeOf } from '@ord/core/edit';
import { isRecord } from '../fs/json-guards.ts';

/**
 * The format version of the file of a project with one play. Version 1 (what 0.1.0 to 0.2.2
 * wrote) is still read: the page upgrades its project to this version (`upgradeStoredProject`)
 * and writes it back, and the first write over a version 1 file keeps that file as
 * `<id>.json.v1-backup`. A file of a version after {@link NEWEST_PROJECT_VERSION} is not read, and
 * stays as it is.
 */
const PROJECT_VERSION = 2;

/** The version of a project with more than one play, and of no other. */
const NEWEST_PROJECT_VERSION = 3;

export type ProjectVersion = 1 | typeof PROJECT_VERSION | typeof NEWEST_PROJECT_VERSION;

/** The format version a project the page wrote is stored in. */
function versionOf(meta: Pick<ProjectMeta, 'plays'>): ProjectVersion {
  return meta.plays.length > 1 ? NEWEST_PROJECT_VERSION : PROJECT_VERSION;
}

function isVersionFor(version: unknown, meta: ProjectMeta): version is ProjectVersion {
  return version === versionOf(meta) || (version === 1 && meta.plays.length === 1);
}

/** The first line of a project file is at most this long, bytes. */
const HEADER_BYTES = 16 * 1024;

export function shapeField(shape: unknown): { shape?: 'vertical' } {
  return shape === 'vertical' ? { shape } : {};
}

function shapeOfProject(project: unknown): FrameShape {
  return isRecord(project) ? storedShapeOf(project.timeline) : 'horizontal';
}

/** The shape of the project `rest` (the text after the first line of a file) holds. */
export function shapeOfBody(rest: string, header: Header): FrameShape {
  try {
    return shapeOfProject(JSON.parse(rest.slice(0, rest.lastIndexOf('}'))));
  } catch {
    return header.shape ?? 'horizontal';
  }
}

/**
 * The first line of a project file: the header without its closing brace, up to the project
 * field. `version` is the format of the project that follows: by default the one a project the
 * page wrote has, the file's own for a body that is copied as it is (a rename or a copy).
 */
export function headerLine(
  id: string,
  meta: ProjectMeta,
  shape: FrameShape,
  version: ProjectVersion = versionOf(meta),
): string {
  const header = JSON.stringify({
    format: PROJECT_FORMAT,
    version,
    id,
    meta,
    ...shapeField(shape),
  });
  return `${header.slice(0, -1)},"project":`;
}

/** The file text of a project: the header on the first line, then the project. */
export function projectFileText(
  id: string,
  meta: ProjectMeta,
  project: unknown,
  version?: ProjectVersion,
): string {
  return `${headerLine(id, meta, shapeOfProject(project), version)}\n${JSON.stringify(project)}}\n`;
}

export interface Header {
  id: string;
  meta: ProjectMeta;
  /** The format version of the project that follows. */
  version: ProjectVersion;
  shape?: 'vertical';
}

/** The header `value` holds; null when it is not a project file's. */
export function headerOf(value: unknown): Header | null {
  if (!isRecord(value) || value.format !== PROJECT_FORMAT || !isProjectId(value.id)) return null;
  const { id, version } = value;
  const meta = checkProjectMeta(value.meta);
  if ('problem' in meta || !isVersionFor(version, meta)) return null;
  return { id, meta, version, ...shapeField(value.shape) };
}

/** `line`, the first line of a project file, parsed as a header; null when it cannot be. */
export function parseHeaderLine(line: string): Header | null {
  if (!line.endsWith(',"project":')) return null;
  try {
    return headerOf(JSON.parse(`${line.slice(0, -'"project":'.length)}"project":null}`));
  } catch {
    return null;
  }
}

/** The start of a file as every version writes it, up to the version. */
const FORMAT_START = new RegExp(`^\\{"format":"${PROJECT_FORMAT}","version":(\\d{1,9})[,}]`);

export interface NewerHeader {
  newer: { plays: ProjectPlay[] };
  shape?: 'vertical';
}

/** What the first line of a newer version's file tells; no plays when it is built another way. */
function newerHeader(line: string): NewerHeader {
  try {
    const header: unknown = JSON.parse(line.replace(/,"project":$/, '}'));
    if (!isRecord(header)) return { newer: { plays: [] } };
    return { newer: { plays: playsOfNewerMeta(header.meta) }, ...shapeField(header.shape) };
  } catch {
    return { newer: { plays: [] } };
  }
}

/** The first line of the open file `handle`: a header, what a newer version's file tells, or null. */
export async function firstLineOf(handle: FileHandle): Promise<Header | NewerHeader | null> {
  const buffer = Buffer.alloc(HEADER_BYTES);
  const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
  const text = buffer.subarray(0, bytesRead).toString('utf-8');
  const end = text.indexOf('\n');
  if (isLaterVersion(Number(FORMAT_START.exec(text)?.[1]), NEWEST_PROJECT_VERSION)) {
    return newerHeader(end < 0 ? text : text.slice(0, end));
  }
  if (end < 0) return null;
  return parseHeaderLine(text.slice(0, end));
}

export async function readFirstLine(file: string): Promise<Header | NewerHeader | null> {
  const handle = await open(file, 'r');
  try {
    return await firstLineOf(handle);
  } finally {
    await handle.close();
  }
}

export function isNewer(first: Header | NewerHeader | null): first is NewerHeader {
  return first !== null && 'newer' in first;
}
