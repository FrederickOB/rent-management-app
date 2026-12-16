import { describe, expect, it } from 'vitest';
import {
  damp,
  dragYawFor,
  emptyInput,
  LIMITS,
  pointerOffset,
  rigGoal,
  scrollProgress,
} from './scene-motion';

describe('ADR-021 (amended 2026-12-16): live illustrations answer the pointer, a drag and the scroll', () => {
  const box = { left: 100, top: 200, width: 400, height: 300 };

  it('reads the pointer across the illustration from -1 to 1, and clamps outside it', () => {
    expect(pointerOffset(100, 200, box)).toEqual({ x: -1, y: -1 });
    expect(pointerOffset(300, 350, box)).toEqual({ x: 0, y: 0 });
    expect(pointerOffset(500, 500, box)).toEqual({ x: 1, y: 1 });
    expect(pointerOffset(9000, -9000, box)).toEqual({ x: 1, y: -1 });
    expect(pointerOffset(0, 0, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('turns with a drag, but never further than the limit either way', () => {
    expect(dragYawFor(0, 400)).toBe(0);
    expect(dragYawFor(40, 400)).toBeCloseTo(Math.PI * 0.08);
    expect(dragYawFor(4000, 400)).toBe(LIMITS.dragYaw);
    expect(dragYawFor(-4000, 400)).toBe(-LIMITS.dragYaw);
    expect(dragYawFor(50, 0)).toBe(0);
  });

  it('measures scroll from -1 entering at the bottom, through 0 centred, to 1 leaving at the top', () => {
    const vh = 800;
    expect(scrollProgress(800, 200, vh)).toBe(-1);
    expect(scrollProgress(300, 200, vh)).toBe(0);
    expect(scrollProgress(-200, 200, vh)).toBe(1);
    expect(scrollProgress(-5000, 200, vh)).toBe(1);
  });

  it('eases toward its goal at the same pace whatever the frame rate', () => {
    let at60 = 0;
    for (let i = 0; i < 60; i += 1) at60 = damp(at60, 1, 5, 1 / 60);
    let at30 = 0;
    for (let i = 0; i < 30; i += 1) at30 = damp(at30, 1, 5, 1 / 30);
    expect(at60).toBeCloseTo(at30, 10);
    expect(at60).toBeGreaterThan(0.99);
    expect(damp(0.4, 1, 5, 0)).toBe(0.4);
  });

  it('at rest, sways only a little on its own, and keeps the composed distance', () => {
    for (let t = 0; t < 60; t += 0.7) {
      const goal = rigGoal({ time: t, phase: 1, input: emptyInput(), scroll: 0 });
      expect(Math.abs(goal.yaw)).toBeLessThanOrEqual(LIMITS.idleYaw);
      expect(Math.abs(goal.pitch)).toBeLessThanOrEqual(LIMITS.idlePitch);
      expect(goal.dolly).toBe(1);
    }
  });

  it('turns toward the pointer when it is over the illustration, and ignores it otherwise', () => {
    const right = { ...emptyInput(), over: true, x: 1, y: -1 };
    const base = rigGoal({ time: 0, phase: 0, input: emptyInput(), scroll: 0 });
    const over = rigGoal({ time: 0, phase: 0, input: right, scroll: 0 });
    expect(over.yaw - base.yaw).toBeCloseTo(LIMITS.pointerYaw);
    expect(over.pitch - base.pitch).toBeCloseTo(LIMITS.pointerPitch);
    const away = rigGoal({ time: 0, phase: 0, input: { ...right, over: false }, scroll: 0 });
    expect(away).toEqual(base);
  });

  it('swings and draws closer as the page scrolls it past, within its limits', () => {
    const base = rigGoal({ time: 0, phase: 0, input: emptyInput(), scroll: 0 });
    const leaving = rigGoal({ time: 0, phase: 0, input: emptyInput(), scroll: 1 });
    expect(base.yaw - leaving.yaw).toBeCloseTo(LIMITS.scrollYaw);
    expect(leaving.dolly).toBeCloseTo(1 - LIMITS.scrollDolly);
  });
});
