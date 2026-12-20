/**
 * Records every file-system write the test process makes below some folders, so that a test can
 * prove a read-only operation wrote nothing there even while another program (osu! itself) is
 * writing to the same folders. The trap replaces the writing functions of `fs` and
 * `fs/promises` while it is active, records the target and lets the call go ahead: it
 * does not block anything. Writes made by child processes and by worker threads (which load
 * their own `fs`) are not seen.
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

/** Functions that change the paths at these argument positions (callback and sync forms too). */
const PATH_ARGUMENTS: readonly (readonly [
  names: readonly string[],
  positions: readonly number[],
])[] = [
  [
    [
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
    ],
    [0],
  ],
  [['copyFile', 'cp', 'symlink'], [1]],
  [
    ['rename', 'link'],
    [0, 1],
  ],
];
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
let installation: Installation | null = null;

/**
 * A path in a form that compares equal for equal places: `..` resolved, relative to the working
 * folder, and on Windows or under `/mnt/<drive>` (WSL's view of a Windows drive) written as
 * `<drive>:/rest` in lower case, since those file systems ignore case.
 */
export function comparablePath(raw: string): string {
  // Mapped before resolving: on Windows `/mnt/c/x` would be resolved against the current drive.
  const wsl = /^\/mnt\/([A-Za-z])(?:\/(.*))?$/.exec(raw);
  const named = wsl ? `${wsl[1]}:/${wsl[2] ?? ''}` : raw;
  const windowsForm = wsl !== null || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\');
  if (windowsForm || process.platform === 'win32') {
    const resolved = path.win32.resolve(named).replace(/^\\\\\?\\/, '');
    return resolved.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  }
  const resolved = path.posix.resolve(raw);
  // A relative path that resolves below `/mnt/<drive>`.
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

function trapsAt(text: string): ActiveTrap[] {
  const comparable = comparablePath(text);
  return [...traps].filter((trap) => trap.roots.some((root) => isUnder(root, comparable)));
}

/** Records `operation` on `target` for each trap whose roots hold it; non-paths are ignored. */
function record(operation: string, target: unknown): void {
  const text = pathText(target);
  if (text === null) return;
  for (const trap of trapsAt(text)) trap.writes.push({ operation, target: text });
}

/** Whether the `flags` argument of `open` allows writing (a missing one reads). */
function opensForWriting(flags: unknown): boolean {
  if (typeof flags === 'number') return (flags & WRITE_FLAG_BITS) !== 0;
  if (typeof flags === 'string') return !READ_ONLY_FLAGS.has(flags);
  return false;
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

/** Whether `module[name]` is a function; a platform may lack some (`lchmod`). */
function has(module: object, name: string): boolean {
  return typeof (module as Record<string, unknown>)[name] === 'function';
}

/** What of a promise-based file handle the trap uses. */
interface OpenedHandle {
  readonly fd: number;
  close: () => Promise<void>;
}

/** The modules and forms of the `fs` API that are replaced. */
const FORMS: readonly { module: object; suffix: string; kind: 'sync' | 'callback' | 'promise' }[] =
  [
    { module: fs, suffix: '', kind: 'callback' },
    { module: fs, suffix: 'Sync', kind: 'sync' },
    { module: fsPromises, suffix: '', kind: 'promise' },
  ];

/** The replaced functions of `fs` and `fs/promises`, and what is known about open files. */
class Installation {
  /** The paths of the descriptors opened below a root, to know what `futimes` and the like change. */
  private readonly descriptorPaths = new Map<number, string>();
  private readonly handlePaths = new WeakMap<object, string>();
  private readonly restorers: (() => void)[] = [];
  private handleClassPatched = false;
  private stopped = false;

  constructor() {
    for (const { module, suffix, kind } of FORMS) {
      const name = (base: string): string => `${base}${suffix}`;
      if (has(module, name('open'))) {
        this.replace(module, name('open'), (original) => this.openWrapper(original, kind));
      }
      if (kind !== 'promise' && has(module, name('close'))) {
        this.replace(module, name('close'), (original) =>
          wrapped(original, (args) => {
            if (typeof args[0] === 'number') this.descriptorPaths.delete(args[0]);
          }),
        );
      }
      for (const [bases, positions] of PATH_ARGUMENTS) {
        for (const base of bases.filter((base) => has(module, name(base)))) {
          this.replace(module, name(base), (original) =>
            wrapped(original, (args) => {
              for (const position of positions) record(base, args[position]);
            }),
          );
        }
      }
      if (kind === 'promise') continue;
      for (const base of BY_DESCRIPTOR.filter((base) => has(module, name(base)))) {
        this.replace(module, name(base), (original) =>
          wrapped(original, (args) => {
            const target =
              typeof args[0] === 'number' ? this.descriptorPaths.get(args[0]) : undefined;
            if (target !== undefined) record(base, target);
          }),
        );
      }
    }
    syncBuiltinESMExports();
  }

  /** Puts every replaced function back. */
  restore(): void {
    this.stopped = true;
    for (const undo of this.restorers.reverse()) undo();
    this.descriptorPaths.clear();
    syncBuiltinESMExports();
  }

  /** Replaces `module[name]` until `restore`. */
  private replace(
    module: object,
    name: string,
    make: (original: AnyFunction) => AnyFunction,
  ): void {
    const holder = module as Record<string, AnyFunction>;
    const original = holder[name]!;
    holder[name] = make(original);
    this.restorers.push(() => {
      holder[name] = original;
    });
  }

  private noteDescriptor(descriptor: unknown, target: string): void {
    if (!this.stopped && typeof descriptor === 'number' && trapsAt(target).length > 0) {
      this.descriptorPaths.set(descriptor, target);
    }
  }

  private openWrapper(original: AnyFunction, kind: 'sync' | 'callback' | 'promise'): AnyFunction {
    const open = (caller: unknown, args: unknown[]): unknown => {
      const target = pathText(args[0]);
      if (target === null) return Reflect.apply(original, caller, args);
      if (opensForWriting(args[1])) record('open', target);
      if (kind === 'callback') {
        const callback = lastCallback(args);
        if (callback !== null) {
          args[args.length - 1] = (error: unknown, descriptor: unknown) => {
            if (!error) this.noteDescriptor(descriptor, target);
            callback(error, descriptor);
          };
        }
        return Reflect.apply(original, caller, args);
      }
      const result = Reflect.apply(original, caller, args);
      if (kind === 'sync') {
        this.noteDescriptor(result, target);
        return result;
      }
      // The open can finish after the trap was stopped; the handle is then left alone.
      return (result as Promise<OpenedHandle>).then((handle) => {
        if (this.stopped) return handle;
        this.patchHandleClass(handle);
        if (trapsAt(target).length > 0) {
          this.handlePaths.set(handle, target);
          this.noteDescriptor(handle.fd, target);
          this.forgetOnClose(handle);
        }
        return handle;
      });
    };
    return function (this: unknown, ...args: unknown[]) {
      return open(this, args);
    };
  }

  /**
   * `close` is a property each handle holds itself, so it is wrapped on the handle. The wrapper
   * stays on handles opened under a trap after it stops; it only forgets the descriptor.
   */
  private forgetOnClose(handle: OpenedHandle): void {
    const close = handle.close;
    const descriptor = handle.fd;
    const descriptorPaths = this.descriptorPaths;
    handle.close = () => {
      descriptorPaths.delete(descriptor);
      return close();
    };
  }

  /**
   * The methods of the handle class `fs.promises.open` returns. The class is reached only through
   * a handle, so this runs when the first one is opened.
   */
  private patchHandleClass(handle: object): void {
    if (this.handleClassPatched) return;
    this.handleClassPatched = true;
    const prototype = Object.getPrototypeOf(handle) as object;
    for (const name of HANDLE_METHODS) {
      this.replace(prototype, name, (original) => {
        const handlePaths = this.handlePaths;
        return function (this: object, ...args: unknown[]) {
          const target = handlePaths.get(this);
          if (target !== undefined) record(name, target);
          return Reflect.apply(original, this, args);
        };
      });
    }
  }
}

/**
 * Starts recording the writes the process makes to anything at or below `roots`. Folders are
 * compared as `comparablePath` does, so the same place named as `/mnt/c/...` or `C:\...` matches.
 * Calls that open, create, change, move, copy over or remove a file or folder count; opening
 * a file only for reading does not. Stop the trap when the test ends.
 */
export function trapWrites(roots: readonly string[]): WriteTrap {
  const trap: ActiveTrap = { roots: roots.flatMap(rootForms), writes: [] };
  if (traps.size === 0) installation = new Installation();
  traps.add(trap);
  return {
    writes: trap.writes,
    stop() {
      if (!traps.delete(trap) || traps.size > 0) return;
      installation?.restore();
      installation = null;
    },
  };
}
