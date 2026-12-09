import { describe, expect, it } from 'vitest';
import { AA_TEXT, colours, contrast, motion, TEXT_PAIRS, type Mode } from './index';

const MODES: readonly Mode[] = ['light', 'dark'];

describe('M15 ADR-019 tokens: motion is short, and never loops', () => {
  it('has three durations in order, each inside the limit', () => {
    const { fast, base, slow } = motion.duration;
    expect(fast).toBeLessThan(base);
    expect(base).toBeLessThan(slow);
    expect(slow).toBeLessThanOrEqual(motion.limit);
    expect(motion.limit).toBe(800);
  });

  it('a whole entrance of four cards still ends inside the limit', () => {
    expect(motion.duration.slow + 3 * motion.stagger).toBeLessThanOrEqual(motion.limit);
  });

  it('each curve is a cubic bezier that starts and ends in time', () => {
    for (const [x1, , x2] of Object.values(motion.curve)) {
      expect(x1).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(1);
      expect(x2).toBeGreaterThanOrEqual(0);
      expect(x2).toBeLessThanOrEqual(1);
    }
  });

  it('only the overshoot curve passes its place', () => {
    expect(Math.max(motion.curve.settle[1], motion.curve.settle[3])).toBeLessThanOrEqual(1);
    expect(motion.curve.overshoot[1]).toBeGreaterThan(1);
  });
});

describe('M15 ADR-019 tokens: a hero’s gradient and the edge under its action', () => {
  it.each(MODES)('%s: the hero’s text reads on the gradient’s lightest point', (mode) => {
    const c = colours[mode];
    expect(contrast(c.heroForeground, c.heroGlow)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrast(c.heroMutedForeground, c.heroGlow)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('both pairs are on the tested list', () => {
    const listed = TEXT_PAIRS.map(([text, fill]) => `${text} on ${fill}`);
    expect(listed).toContain('heroForeground on heroGlow');
    expect(listed).toContain('heroMutedForeground on heroGlow');
  });

  it.each(MODES)('%s: the glow is lighter than the hero it fades into', (mode) => {
    const c = colours[mode];
    expect(contrast(c.heroGlow, '#000000')).toBeGreaterThan(contrast(c.hero, '#000000'));
  });

  it.each(MODES)('%s: the edge is darker than the gold it sits under', (mode) => {
    const c = colours[mode];
    expect(contrast(c.highlightEdge, '#000000')).toBeLessThan(contrast(c.highlight, '#000000'));
  });
});
