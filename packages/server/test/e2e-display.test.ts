/** The guard that keeps the end-to-end tests' windows off the user's own desktop. */
import { describe, expect, it } from 'vitest';
import {
  ALLOW_DISPLAY,
  XVFB_MARK,
  X11_SWITCH,
  assertSafeDisplay,
  displayProblem,
  GPU_SWITCHES,
  displaySwitches,
  gpuEnvironment,
  gpuProblem,
  hostGpuEnvironment,
  isWsl,
  onHostGpu,
  x11Environment,
} from '../../../test-support/e2e-display.ts';

const WSL_KERNEL = () => 'Linux version 6.6.87.2-microsoft-standard-WSL2';
const PLAIN_KERNEL = () => 'Linux version 6.8.0-generic';

describe('detecting WSL', () => {
  it('goes by the environment, else the kernel version', () => {
    expect(isWsl({ WSL_DISTRO_NAME: 'Ubuntu' }, PLAIN_KERNEL)).toBe(true);
    expect(isWsl({}, WSL_KERNEL)).toBe(true);
    expect(isWsl({}, PLAIN_KERNEL)).toBe(false);
  });
});

describe('the display the app may open its windows on', () => {
  it('is refused on WSL unless the tests run in a virtual X server', () => {
    const env = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' };
    expect(displayProblem('linux', env, WSL_KERNEL)).toContain('npm run test:e2e');
    expect(displayProblem('linux', { ...env, [XVFB_MARK]: '1' }, WSL_KERNEL)).toBeNull();
    expect(displayProblem('linux', { ...env, [ALLOW_DISPLAY]: '1' }, WSL_KERNEL)).toBeNull();
    expect(displayProblem('linux', { ...env, [XVFB_MARK]: '0' }, WSL_KERNEL)).not.toBeNull();
  });

  it('is not refused elsewhere', () => {
    expect(displayProblem('linux', { DISPLAY: ':0' }, PLAIN_KERNEL)).toBeNull();
    expect(displayProblem('win32', {}, WSL_KERNEL)).toBeNull();
    expect(displayProblem('darwin', {}, WSL_KERNEL)).toBeNull();
  });

  it('throws from the guard on WSL without the mark, before anything is started', () => {
    expect(() => assertSafeDisplay({ WSL_DISTRO_NAME: 'Ubuntu' }, 'linux')).toThrow(
      'virtual X server',
    );
    expect(() =>
      assertSafeDisplay({ WSL_DISTRO_NAME: 'Ubuntu', [XVFB_MARK]: '1' }, 'linux'),
    ).not.toThrow();
  });
});

describe('the environment and switches of the app', () => {
  it('follow DISPLAY on Linux: no Wayland socket, no Wayland session, the X11 switch', () => {
    const env = {
      DISPLAY: ':99',
      WAYLAND_DISPLAY: 'wayland-0',
      XDG_SESSION_TYPE: 'wayland',
      A: '1',
    };
    expect(x11Environment(env, 'linux')).toEqual({ DISPLAY: ':99', A: '1' });
    expect(x11Environment({ ...env, XDG_SESSION_TYPE: 'tty' }, 'linux').XDG_SESSION_TYPE).toBe(
      'tty',
    );
    expect(displaySwitches({ DISPLAY: ':99' }, 'linux')).toEqual([X11_SWITCH]);
    expect(X11_SWITCH).toBe('--ozone-platform=x11');
  });

  it('are left alone on a Wayland-only desktop, which has no X display to follow', () => {
    const env = { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' };
    expect(x11Environment(env, 'linux')).toBe(env);
    expect(displaySwitches(env, 'linux')).toEqual([]);
  });

  it('are left alone on other platforms', () => {
    const env = { WAYLAND_DISPLAY: 'x' };
    expect(x11Environment(env, 'win32')).toBe(env);
    expect(displaySwitches({ DISPLAY: ':0' }, 'win32')).toEqual([]);
  });
});

describe('the host GPU (ORD_E2E_GPU, WSL only)', () => {
  const wsl = { WSL_DISTRO_NAME: 'Ubuntu' };
  const everything = () => true;

  it('is available on WSL with the device and the d3d12 driver', () => {
    expect(gpuProblem('linux', wsl, everything)).toBeNull();
  });

  it('says what is missing, so that the run can fall back with a reason', () => {
    expect(gpuProblem('linux', wsl, (file) => file !== '/dev/dxg')).toContain('/dev/dxg');
    expect(gpuProblem('linux', wsl, (file) => !file.endsWith('d3d12_dri.so'))).toContain('d3d12');
    expect(gpuProblem('linux', wsl, (file) => !file.endsWith('libd3d12.so'))).toContain(
      'libd3d12.so',
    );
    expect(gpuProblem('linux', {}, everything, PLAIN_KERNEL)).toContain('only applies under WSL');
    expect(gpuProblem('win32', wsl, everything)).toContain('only applies under WSL');
  });

  it('is used only when asked for and available', () => {
    expect(onHostGpu({ ...wsl }, 'linux', everything)).toBe(false);
    expect(onHostGpu({ ...wsl, ORD_E2E_GPU: '1' }, 'linux', everything)).toBe(true);
    expect(onHostGpu({ ...wsl, ORD_E2E_GPU: '1' }, 'linux', () => false)).toBe(false);
    expect(onHostGpu({ ORD_E2E_GPU: '1' }, 'win32', everything)).toBe(false);
  });

  it('adds its switches and environment only when used', () => {
    const asked = { ...wsl, ORD_E2E_GPU: '1', DISPLAY: ':99' };
    // The file checks are real here, so only the not-used side is asserted on any machine.
    expect(displaySwitches({ DISPLAY: ':99' }, 'linux')).toEqual([X11_SWITCH]);
    expect(hostGpuEnvironment(wsl, 'linux')).toEqual({});
    if (onHostGpu(asked, 'linux')) {
      expect(displaySwitches(asked, 'linux')).toEqual([X11_SWITCH, ...GPU_SWITCHES]);
    }
  });

  it('puts the WSL libraries first on the library path and lets the adapter be chosen', () => {
    const base = gpuEnvironment({ LD_LIBRARY_PATH: '/opt/lib' });
    expect(base.LD_LIBRARY_PATH).toBe('/usr/lib/wsl/lib:/opt/lib');
    expect(base.GALLIUM_DRIVER).toBe('d3d12');
    expect(base.MESA_D3D12_DEFAULT_ADAPTER_NAME).toBe('NVIDIA');
    expect(gpuEnvironment({}).LD_LIBRARY_PATH).toBe('/usr/lib/wsl/lib');
    expect(gpuEnvironment({ ORD_E2E_GPU_ADAPTER: 'Intel' }).MESA_D3D12_DEFAULT_ADAPTER_NAME).toBe(
      'Intel',
    );
  });
});
