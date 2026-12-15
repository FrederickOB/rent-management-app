import { describe, expect, it } from 'vitest';
import { canRun3d, type DeviceSigns } from './can-run-3d';

const capable: DeviceSigns = {
  webgl2: true,
  reducedMotion: false,
  saveData: false,
  effectiveType: '4g',
  deviceMemory: 8,
  cores: 8,
};

describe('M17 3D gate: only a capable device trades its still for the live scene (ADR-021)', () => {
  it('runs on a capable device', () => {
    expect(canRun3d(capable)).toEqual({ run: true });
  });

  it('runs where the browser reports none of the optional signs (Safari, Firefox)', () => {
    expect(canRun3d({ webgl2: true, reducedMotion: false })).toEqual({ run: true });
  });

  it.each([
    [{ reducedMotion: true }, 'reduced-motion'],
    [{ webgl2: false }, 'no-webgl2'],
    [{ saveData: true }, 'save-data'],
    [{ effectiveType: '3g' }, 'slow-network'],
    [{ effectiveType: '2g' }, 'slow-network'],
    [{ effectiveType: 'slow-2g' }, 'slow-network'],
    [{ deviceMemory: 2 }, 'low-memory'],
    [{ cores: 2 }, 'few-cores'],
  ] as const)('keeps the still when %o (%s)', (change, reason) => {
    expect(canRun3d({ ...capable, ...change })).toEqual({ run: false, reason });
  });

  it('puts reduced motion first, whatever else the device can do', () => {
    expect(canRun3d({ ...capable, reducedMotion: true, webgl2: false })).toEqual({
      run: false,
      reason: 'reduced-motion',
    });
  });
});
