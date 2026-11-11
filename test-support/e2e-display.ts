// Keeps the end-to-end tests' windows off the user's own desktop. Under WSLg a real desktop is
// reachable through both DISPLAY (:0) and WAYLAND_DISPLAY, so an app started with the shell's
// environment can open its window there and take the user's focus. `scripts/test-e2e.mjs` runs the
// tests in a virtual X server (`xvfb-run`) and marks that with `ORD_E2E_XVFB_ACTIVE`; the helpers
// here refuse to start an app without the mark on WSL, and make an app that does start follow
// DISPLAY (X11) whatever else the environment offers.
import { existsSync, readFileSync } from 'node:fs';

/** Set by `scripts/test-e2e.mjs` for the tests it runs inside a virtual X server. */
export const XVFB_MARK = 'ORD_E2E_XVFB_ACTIVE';

/** Set to `1` to run the tests on the real display anyway (windows appear on the desktop). */
export const ALLOW_DISPLAY = 'ORD_E2E_ALLOW_DISPLAY';

/** The Chromium switch that makes the app use the X server `DISPLAY` names. */
export const X11_SWITCH = '--ozone-platform=x11';

/** The variable that asks for the host GPU in the tests (WSL only; see {@link gpuProblem}). */
export const GPU_REQUEST = 'ORD_E2E_GPU';

/** Where WSL exposes its libraries for the host GPU (the d3d12 and dxcore libraries). */
export const WSL_LIB_DIR = '/usr/lib/wsl/lib';

/** The WSL device the host GPU is reached through. */
const WSL_GPU_DEVICE = '/dev/dxg';

/** Mesa's d3d12 driver, which draws on the host GPU through that device. */
const D3D12_DRIVER_FILES = [
  '/usr/lib/x86_64-linux-gnu/dri/d3d12_dri.so',
  '/usr/lib64/dri/d3d12_dri.so',
  '/usr/lib/dri/d3d12_dri.so',
];

/** Chromium switches that make WebGL use the host GPU through Mesa's OpenGL (d3d12) driver. */
export const GPU_SWITCHES = ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist'];

type Env = Readonly<Record<string, string | undefined>>;

/** Whether this is Linux running under WSL (by its environment, else the kernel's version). */
export function isWsl(env: Env, kernelVersion: () => string = readKernelVersion): boolean {
  return env.WSL_DISTRO_NAME !== undefined || /microsoft/i.test(kernelVersion());
}

function readKernelVersion(): string {
  try {
    return readFileSync('/proc/version', 'utf8');
  } catch {
    return '';
  }
}

/**
 * Why the app must not be started in this environment, or null when it may. On WSL the display
 * is the user's desktop unless the tests run in a virtual X server (the mark); `ALLOW_DISPLAY`
 * lets a user who wants the windows on screen say so.
 */
export function displayProblem(
  platform: string,
  env: Env,
  kernelVersion: () => string = readKernelVersion,
): string | null {
  if (platform !== 'linux' || env[XVFB_MARK] === '1' || env[ALLOW_DISPLAY] === '1') return null;
  if (!isWsl(env, kernelVersion)) return null;
  return (
    'The end-to-end tests would open their windows on your desktop and take its focus. Run them ' +
    `with "npm run test:e2e", which uses a virtual X server (xvfb-run), or set ${ALLOW_DISPLAY}=1 ` +
    'to use the real display on purpose.'
  );
}

/** Throws when the app must not be started here (see {@link displayProblem}). */
export function assertSafeDisplay(
  env: Env = process.env,
  platform: string = process.platform,
): void {
  const problem = displayProblem(platform, env);
  if (problem !== null) throw new Error(problem);
}

/** Whether the app is to be started on the X server `DISPLAY` names (Linux with one). */
function followsDisplay(env: Env, platform: string): boolean {
  return platform === 'linux' && Boolean(env.DISPLAY);
}

/**
 * `env` for the app: on Linux with an X display, without what makes Chromium choose Wayland
 * (`WAYLAND_DISPLAY`, a Wayland session type), so that the app uses DISPLAY, the virtual X
 * server's. Without `DISPLAY` (a Wayland-only desktop) it is left as it is.
 */
export function x11Environment(
  env: Record<string, string>,
  platform: string = process.platform,
): Record<string, string> {
  if (!followsDisplay(env, platform)) return env;
  const { WAYLAND_DISPLAY: _wayland, ...rest } = env;
  if (rest.XDG_SESSION_TYPE === 'wayland') delete rest.XDG_SESSION_TYPE;
  return rest;
}

/**
 * The command line switches the app is started with here: X11 when there is an X display, and
 * the host GPU's when the tests are to use it (a test that needs the software renderer adds its
 * own switches after these).
 */
export function displaySwitches(
  env: Env = process.env,
  platform: string = process.platform,
): string[] {
  return [
    ...(followsDisplay(env, platform) ? [X11_SWITCH] : []),
    ...(onHostGpu(env, platform) ? GPU_SWITCHES : []),
  ];
}

/**
 * Why the host GPU cannot be used for the tests here, or null when it can. It is reached on WSL
 * only, through the device `/dev/dxg` and Mesa's d3d12 driver.
 */
export function gpuProblem(
  platform: string,
  env: Env,
  exists: (file: string) => boolean = existsSync,
  kernelVersion: () => string = readKernelVersion,
): string | null {
  if (platform !== 'linux' || !isWsl(env, kernelVersion)) {
    return `${GPU_REQUEST} only applies under WSL; the tests use the default renderer here`;
  }
  if (!exists(WSL_GPU_DEVICE)) return `${WSL_GPU_DEVICE} is missing (no GPU passthrough in WSL)`;
  if (!D3D12_DRIVER_FILES.some(exists)) {
    return "Mesa's d3d12 driver (d3d12_dri.so) is not installed (package libgl1-mesa-dri)";
  }
  if (!exists(`${WSL_LIB_DIR}/libd3d12.so`)) return `${WSL_LIB_DIR}/libd3d12.so is missing`;
  return null;
}

/**
 * The environment variables that point Mesa at the host GPU: the d3d12 driver, the adapter
 * (a substring of its name; `ORD_E2E_GPU_ADAPTER` chooses another than NVIDIA) and the WSL
 * libraries first on the library path.
 */
export function gpuEnvironment(env: Env): Record<string, string> {
  const libraries = env.LD_LIBRARY_PATH ? `${WSL_LIB_DIR}:${env.LD_LIBRARY_PATH}` : WSL_LIB_DIR;
  return {
    GALLIUM_DRIVER: 'd3d12',
    MESA_D3D12_DEFAULT_ADAPTER_NAME: env.ORD_E2E_GPU_ADAPTER || 'NVIDIA',
    LD_LIBRARY_PATH: libraries,
  };
}

/**
 * Whether the tests run on the host GPU: asked for with `ORD_E2E_GPU=1` and available here (see
 * {@link gpuProblem}); otherwise they use the default renderer, which on a machine without a GPU
 * is the software one.
 */
export function onHostGpu(
  env: Env = process.env,
  platform: string = process.platform,
  exists: (file: string) => boolean = existsSync,
): boolean {
  return env[GPU_REQUEST] === '1' && gpuProblem(platform, env, exists) === null;
}

/** What to add to the app's environment so that it draws on the host GPU (none when it is not to). */
export function hostGpuEnvironment(
  env: Env = process.env,
  platform: string = process.platform,
): Record<string, string> {
  return onHostGpu(env, platform) ? gpuEnvironment(env) : {};
}
