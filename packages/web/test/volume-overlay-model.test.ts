/** The volume display's rules: what shows it, what each key changes, when it hides. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOLUME } from '../src/audio/volume.ts';
import type { VolumeMutes, VolumeSettings } from '../src/audio/volume.ts';
import { HIDE_DELAY_MS, VolumeOverlayModel } from '../src/ui/volume-overlay-model.ts';

/** A model over volumes kept in variables; `studio` can be switched. */
function setup(start: VolumeSettings = DEFAULT_VOLUME) {
  const state = {
    volume: start,
    mutes: { master: false, listen: false } as VolumeMutes,
    studio: false,
  };
  const model = new VolumeOverlayModel({
    volume: () => state.volume,
    muted: () => state.mutes,
    // Only stores the value: the model itself must end a mute when a volume is turned up.
    setVolume(meter, percent) {
      state.volume = { ...state.volume, [meter]: percent };
    },
    setMuted(meter, muted) {
      state.mutes[meter] = muted;
    },
    studio: () => state.studio,
  });
  return { state, model };
}

describe('the keys of the volume display', () => {
  it('shows the display and changes Master with the first press while it hides', () => {
    const { state, model } = setup();
    expect(model.visible).toBe(false);
    expect(model.press('up', 0)).toBe(true);
    expect(model.visible).toBe(true);
    expect(model.selected).toBe('master');
    expect(state.volume.master).toBe(51);
    expect(model.press('down', 1000)).toBe(true);
    expect(state.volume.master).toBe(50);
  });

  it('does not take Alt+←/→ while it hides, and leaves the volumes alone', () => {
    const { state, model } = setup();
    expect(model.press('next', 0)).toBe(false);
    expect(model.press('previous', 0)).toBe(false);
    expect(model.visible).toBe(false);
    expect(state.volume).toEqual(DEFAULT_VOLUME);
  });

  it('picks the next meter, round from the last to the first and back', () => {
    const { model } = setup();
    model.press('up', 0);
    const picked = (key: 'next' | 'previous', at: number) => {
      model.press(key, at);
      return model.selected;
    };
    expect([picked('next', 10), picked('next', 20), picked('next', 30)]).toEqual([
      'music',
      'effects',
      'master',
    ]);
    expect(picked('previous', 40)).toBe('effects');
  });

  it('changes the meter picked', () => {
    const { state, model } = setup();
    model.press('up', 0);
    model.press('next', 10);
    model.press('up', 2000);
    expect(state.volume).toEqual({ ...DEFAULT_VOLUME, master: 51, music: 81 });
  });

  it('shows itself again with Master picked, whatever was picked before', () => {
    const { model } = setup();
    model.press('up', 0);
    model.press('next', 10);
    expect(model.selected).toBe('music');
    model.tick(5000, false);
    expect(model.visible).toBe(false);
    model.press('up', 6000);
    expect(model.selected).toBe('master');
  });

  it('mutes Master with Ctrl+F4, shows the display and un-mutes on the second press', () => {
    const { state, model } = setup();
    expect(model.press('mute', 0)).toBe(true);
    expect(state.mutes.master).toBe(true);
    expect(model.visible).toBe(true);
    model.press('mute', 10);
    expect(state.mutes.master).toBe(false);
  });

  it('ends the mute when the volume is turned up, but not when it is turned down', () => {
    const { state, model } = setup();
    model.press('mute', 0);
    model.press('down', 2000);
    expect(state.mutes.master).toBe(true);
    model.press('up', 4000);
    expect(state.mutes.master).toBe(false);
  });

  it('ends the mute when turned up at 100 %, though the value cannot move', () => {
    const { state, model } = setup({ ...DEFAULT_VOLUME, master: 100 });
    model.press('mute', 0);
    expect(state.mutes.master).toBe(true);
    model.press('up', 2000);
    expect(state.volume.master).toBe(100);
    expect(state.mutes.master).toBe(false);
  });
});

describe('hiding', () => {
  it('hides a second after the last use, and not before', () => {
    const { model } = setup();
    model.press('up', 0);
    expect(model.tick(HIDE_DELAY_MS - 1, false)).toBe(false);
    expect(model.visible).toBe(true);
    model.press('up', 500);
    expect(model.tick(500 + HIDE_DELAY_MS - 1, false)).toBe(false);
    expect(model.tick(500 + HIDE_DELAY_MS, false)).toBe(true);
    expect(model.visible).toBe(false);
  });

  it('stays while the pointer is on it, and counts from when the pointer leaves', () => {
    const { model } = setup();
    model.press('up', 0);
    expect(model.tick(10_000, true)).toBe(false);
    expect(model.visible).toBe(true);
    model.touch(10_000);
    expect(model.tick(10_500, false)).toBe(false);
    expect(model.tick(11_000, false)).toBe(true);
  });
});

describe('the pointer and the wheel', () => {
  it('picks the meter the pointer is on, and the wheel and a drag change that one', () => {
    const { state, model } = setup();
    model.press('up', 0);
    model.pick('effects', 100);
    expect(model.selected).toBe('effects');
    // A notch up (negative deltaY) turns it up.
    model.wheel(-100, 2000);
    expect(state.volume.effects).toBe(81);
    model.wheel(100, 4000, 'music');
    expect(state.volume.music).toBe(79);
    expect(model.selected).toBe('music');
    // 200 px is the whole range: 20 px up is 10 %.
    model.drag('effects', 20, 6000);
    expect(state.volume.effects).toBe(91);
  });

  it('turns Alt+wheel on a hidden display into a step of the volume, accelerating in a run', () => {
    const { state, model } = setup({ ...DEFAULT_VOLUME, master: 10 });
    model.wheel(-100, 0);
    model.wheel(-100, 40);
    model.wheel(-100, 80);
    expect(model.visible).toBe(true);
    // 10 -> 11 -> 13 -> 16.
    expect(state.volume.master).toBe(16);
  });

  it('speeds up a meter only with its own quick steps', () => {
    const { state, model } = setup();
    model.press('up', 0);
    model.pick('music', 10);
    // Master took a step 20 ms ago, but Music has none: its step is a single one.
    model.wheel(-100, 20, 'music');
    expect(state.volume.music).toBe(81);
    model.wheel(-100, 60, 'music');
    expect(state.volume.music).toBe(83);
  });

  it('adds up a touchpad’s small scrolls', () => {
    const { state, model } = setup();
    for (let i = 0; i < 5; i++) model.wheel(-5, i * 20);
    // 5 x 5 px = 25 px = half a percent.
    expect(state.volume.master).toBe(50);
    for (let i = 5; i < 10; i++) model.wheel(-5, i * 20);
    expect(state.volume.master).toBe(51);
  });
});

describe('in the studio', () => {
  it('has the listening volume only, which the keys change; Master is left alone', () => {
    const { state, model } = setup();
    state.studio = true;
    expect(model.meters()).toEqual(['listen']);
    model.press('up', 0);
    expect(state.volume).toEqual({ ...DEFAULT_VOLUME, listen: 81 });
    expect(model.selected).toBe('listen');
  });

  it('does not take Alt+←/→, even while it shows (the timeline nudges with them)', () => {
    const { state, model } = setup();
    state.studio = true;
    model.press('up', 0);
    expect(model.press('next', 10)).toBe(false);
    expect(model.press('previous', 10)).toBe(false);
  });

  it('mutes the listening volume with Ctrl+F4', () => {
    const { state, model } = setup();
    state.studio = true;
    model.press('mute', 0);
    expect(state.mutes).toEqual({ master: false, listen: true });
    expect(model.muteMeter).toBe('listen');
  });

  it('has the listening volume picked when the studio opens over another meter', () => {
    const { state, model } = setup();
    model.press('up', 0);
    model.press('next', 10);
    model.press('next', 20);
    state.studio = true;
    expect(model.selected).toBe('listen');
  });
});
