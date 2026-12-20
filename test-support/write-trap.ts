/**
 * Records every file-system write the test process makes below some folders, so that a test can
 * prove a read-only operation wrote nothing there even while another program (osu! itself) is
 * writing to the same folders. The trap replaces the writing functions of `fs` and
 * `fs/promises` while it is active, records the target and lets the call go ahead: it
 * does not block anything. Writes made by child processes are not seen.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A write the process made below a trapped root. */
export interface TrappedWrite {
  /** The `fs` function that was called, without the `Sync` suffix. */
  readonly operation: string;
  /** The path the function was given, as it was given. */
  readonly target: string;
}

export interface WriteTrap {
  /** Every write recorded since the trap started, in call order. */
  readonly writes: readonly TrappedWrite[];
  /** Stops recording; the original functions come back when the last trap stops. */
  stop(): void;
}

type AnyFunction = (...args: unknown[]) => unknown;

interface ActiveTrap {
  readonly roots: readonly string[];
  readonly writes: TrappedWrite[];
}

/** Functions whose first argument is a path they change. */
const FIRST_PATH = [
  'writeFile',
  'appendFile',
  'mkdir',
  'mkdtemp',
  'rm',
  'rmdir',
  'unlink',
  'truncate',
  'utimes',
  'lutimes',
  'chmod',
  'lchmod',
  'chown',
  'lchown',
  'createWriteStream',
];
/** Functions whose second argument is the path they create or overwrite. */
const SECOND_PATH = ['copyFile', 'cp', 'symlink'];
/** Functions that change both of their path arguments. */
const BOTH_PATHS = ['rename', 'link'];
/** Functions that change the file a descriptor opened. */
const BY_DESCRIPTOR = ['futimes', 'fchmod', 'fchown', 'ftruncate'];
/** Methods of a promise-based file handle that change the file without opening it again. */
const HANDLE_METHODS = ['utimes', 'chmod', 'chown', 'truncate'];

const READ_ONLY_FLAGS = new Set(['r', 'rs', 'sr']);
const WRITE_FLAG_BITS =
  fs.constants.O_WRONLY |
  fs.constants.O_RDWR |
  fs.constants.O_CREAT |
  fs.constants.O_TRUNC |
  fs.constants.O_APPEND;

const traps = new Set<ActiveTrap>();
/** The paths of the descriptors opened below a root, to know what `futimes` and the like change. */
const descriptorPaths = new Map<number, string>();
const handlePaths = new WeakMap<object, string>();
let restore: (() => void) | null = null;

/**
 * A path in a form that compares equal for equal places: `..` resolved, relative to the working
 * folder, and on Windows or under `/mnt/<drive>` (WSL's view of a Windows drive) written as
 * `<drive>:/rest` in lower case, since those file systems ignore case.
 */
export function comparablePath(raw: string): string {
  const windowsForm = /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\');
  if (windowsForm || process.platform === 'win32') {
    const resolved = path.win32.resolve(raw).replace(/^\\\\\?\\/, '');
    return resolved.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  }
  const resolved = path.posix.resolve(raw);
  const drive = /^\/mnt\/([A-Za-z])(\/.*)?$/.exec(resolved);
  const comparable = drive ? `${drive[1]}:${drive[2] ?? ''}`.toLowerCase() : resolved;
  return comparable.length > 1 ? comparable.replace(/\/+$/, '') : comparable;
}

/** The roots a trap compares against: each as given and, when it exists, with symlinks resolved. */
function rootForms(root: string): string[] {
  const forms = [comparablePath(root)];
  try {
    forms.push(comparablePath(fs.realpathSync(root)));
  } catch {
    // A root that does not exist yet can only be reached by its own name.
  }
  return forms;
}

function isUnder(root: string, target: string): boolean {
  if (target === root) return true;
  return target.startsWith(root.endsWith('/') ? root : `${root}/`);
}

/** The text of a path argument, or null when the argument names no file (a descriptor, a handle). */
function pathText(argument: unknown): string | null {
  if (typeof argument === 'string') return argument;
  if (argument instanceof URL) return fileURLToPath(argument);
  if (Buffer.isBuffer(argument)) return argument.toString();
  return null;
}

function record(operation: string, target: unknown): void {
  const text = pathText(target);
  if (text === null) return;
  recordPath(operation, text);
}

function trapsAt(text: string): ActiveTrap[] {
  const comparable = comparablePath(text);
  return [...traps].filter((trap) => trap.roots.some((root) => isUnder(root, comparable)));
}

function recordPath(operation: string, text: string): void {
  for (const trap of trapsAt(text)) trap.writes.push({ operation, target: text });
}

/** Whether the `flags` argument of `open` allows writing (a missing one reads). */
function opensForWriting(flags: unknown): boolean {
  if (typeof flags === 'number') return (flags & WRITE_FLAG_BITS) !== 0;
  if (typeof flags === 'string') return !READ_ONLY_FLAGS.has(flags);
  return false;
}

function noteDescriptor(descriptor: unknown, target: string): void {
  if (typeof descriptor === 'number' && trapsAt(target).length > 0) {
    descriptorPaths.set(descriptor, target);
  }
}

/** `original` with the arguments passed through; `inspect` sees them first. */
function wrapped(original: AnyFunction, inspect: (args: unknown[]) => void): AnyFunction {
  return function (this: unknown, ...args: unknown[]) {
    inspect(args);
    return Reflect.apply(original, this, args);
  };
}

/** The last argument when it is the callback of a callback-style call. */
function lastCallback(args: unknown[]): AnyFunction | null {
  const last = args.at(-1);
  return typeof last === 'function' ? (last as AnyFunction) : null;
}

function openWrapper(original: AnyFunction, kind: 'sync' | 'callback' | 'promise'): AnyFunction {
  return function (this: unknown, ...args: unknown[]) {
    const target = pathText(args[0]);
    if (target !== null && opensForWriting(args[1])) recordPath('open', target);
    if (target === null) return Reflect.apply(original, this, args);
    if (kind === 'callback') {
      const callback = lastCallback(args);
      if (callback !== null) {
        args[args.length - 1] = (error: unknown, descriptor: unknown) => {
          if (!error) noteDescriptor(descriptor, target);
          callback(error, descriptor);
        };
      }
      return Reflect.apply(original, this, args);
    }
    const result = Reflect.apply(original, this, args);
    if (kind === 'sync') {
      noteDescriptor(result, target);
      return result;
    }
    return (result as Promise<{ fd: number }>).then((handle) => {
      if (trapsAt(target).length > 0) handlePaths.set(handle, target);
      noteDescriptor(handle.fd, target);
      patchHandleClass(handle);
      return handle;
    });
  };
}

function closeWrapper(original: AnyFunction): AnyFunction {
  return wrapped(original, (args) => {
    if (typeof args[0] === 'number') descriptorPaths.delete(args[0]);
  });
}

function descriptorWrapper(original: AnyFunction, operation: string): AnyFunction {
  return wrapped(original, (args) => {
    const target = typeof args[0] === 'number' ? descriptorPaths.get(args[0]) : undefined;
    if (target !== undefined) recordPath(operation, target);
  });
}

/** Names of `module` that hold functions, so that a platform without `lchmod` is skipped. */
function has(module: object, name: string): boolean {
  return typeof (module as Record<string, unknown>)[name] === 'function';
}

/** Replaces `module[name]` for as long as the trap is installed. */
function replace(
  restorers: (() => void)[],
  module: object,
  name: string,
  make: (original: AnyFunction) => AnyFunction,
): void {
  const holder = module as Record<string, AnyFunction>;
  const original = holder[name]!;
  holder[name] = make(original);
  restorers.push(() => {
    holder[name] = original;
  });
}

let patchHandleClass: (handle: object) => void = () => {};

function install(): () => void {
  const restorers: (() => void)[] = [];
  const handleClassRestorers: (() => void)[] = [];
  let handleClassPatched = false;
  patchHandleClass = (handle) => {
    if (handleClassPatched) return;
    handleClassPatched = true;
    const prototype = Object.getPrototypeOf(handle) as object;
    for (const name of HANDLE_METHODS) {
      replace(
        handleClassRestorers,
        prototype,
        name,
        (original) =>
          function (this: object, ...args: unknown[]) {
            const target = handlePaths.get(this);
            if (target !== undefined) recordPath(name, target);
            return Reflect.apply(original, this, args);
          },
      );
    }
    replace(
      handleClassRestorers,
      prototype,
      'close',
      (original) =>
        function (this: { fd: number }, ...args: unknown[]) {
          descriptorPaths.delete(this.fd);
          return Reflect.apply(original, this, args);
        },
    );
  };

  const both: [object, string][] = [
    [fs, ''],
    [fs, 'Sync'],
    [fsPromises, ''],
  ];
  for (const [module, suffix] of both) {
    const kind = module === fsPromises ? 'promise' : suffix === 'Sync' ? 'sync' : 'callback';
    const name = (base: string): string => `${base}${suffix}`;
    if (has(module, name('open'))) {
      replace(restorers, module, name('open'), (original) => openWrapper(original, kind));
    }
    if (kind !== 'promise' && has(module, name('close'))) {
      replace(restorers, module, name('close'), closeWrapper);
    }
    for (const base of FIRST_PATH) {
      if (!has(module, name(base))) continue;
      replace(restorers, module, name(base), (original) =>
        wrapped(original, (args) => record(base, args[0])),
      );
    }
    for (const base of SECOND_PATH) {
      if (!has(module, name(base))) continue;
      replace(restorers, module, name(base), (original) =>
        wrapped(original, (args) => record(base, args[1])),
      );
    }
    for (const base of BOTH_PATHS) {
      if (!has(module, name(base))) continue;
      replace(restorers, module, name(base), (original) =>
        wrapped(original, (args) => {
          record(base, args[0]);
          record(base, args[1]);
        }),
      );
    }
    if (kind !== 'promise') {
      for (const base of BY_DESCRIPTOR) {
        if (!has(module, name(base))) continue;
        replace(restorers, module, name(base), (original) => descriptorWrapper(original, base));
      }
    }
  }
  syncBuiltinESMExports();
  return () => {
    for (const undo of [...handleClassRestorers, ...restorers].reverse()) undo();
    handleClassPatched = false;
    patchHandleClass = () => {};
    descriptorPaths.clear();
    syncBuiltinESMExports();
  };
}

/**
 * Starts recording the writes the process makes to anything at or below `roots`. Folders are
 * compared as `comparablePath` does, so the same place named as `/mnt/c/...` or `C:\...` matches.
 * Calls that open, create, change, move, copy over or remove a file or folder count; opening
 * a file only for reading does not. Stop the trap when the test ends.
 */
export function trapWrites(roots: readonly string[]): WriteTrap {
  const trap: ActiveTrap = { roots: roots.flatMap(rootForms), writes: [] };
  if (traps.size === 0) restore = install();
  traps.add(trap);
  return {
    writes: trap.writes,
    stop() {
      if (!traps.delete(trap) || traps.size > 0) return;
      restore?.();
      restore = null;
    },
  };
}
