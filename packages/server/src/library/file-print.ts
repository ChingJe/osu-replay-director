import { lstat } from 'node:fs/promises';
import type { BigIntStats } from 'node:fs';
import { hashFile } from '../fs/file-hash.ts';

/** Size, then the times of the last change of the contents and of the file, in ns. */
export type FilePrint = readonly [size: string, mtimeNs: string, ctimeNs: string];

export function isPrint(value: unknown): value is FilePrint {
  return Array.isArray(value) && value.length === 3 && value.every((it) => typeof it === 'string');
}

function printOf({ size, mtimeNs, ctimeNs }: BigIntStats): FilePrint {
  return [String(size), String(mtimeNs), String(ctimeNs)];
}

function samePrint(a: FilePrint, b: FilePrint): boolean {
  return a.every((value, i) => value === b[i]);
}

export interface PairPrint {
  old: FilePrint;
  copy: FilePrint;
}

/** Null unless both are plain files, and not one and the same. */
export async function printPair(old: string, copy: string): Promise<PairPrint | null> {
  const look = (file: string) => lstat(file, { bigint: true }).catch(() => null);
  const [a, b] = [await look(old), await look(copy)];
  if (a?.isFile() !== true || b?.isFile() !== true) return null;
  if (a.dev === b.dev && a.ino === b.ino) return null;
  return { old: printOf(a), copy: printOf(b) };
}

export function samePair(a: PairPrint, b: PairPrint): boolean {
  return samePrint(a.old, b.old) && samePrint(a.copy, b.copy);
}

export async function sameContents(old: string, copy: string): Promise<boolean> {
  return (await hashFile(old)).sha256 === (await hashFile(copy)).sha256;
}
