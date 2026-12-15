import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_NAMES, scenes } from '../components/three/scene-meta';

const root = path.resolve(import.meta.dirname, '..');

describe('M17 stills: every illustration has its still, its words and its size (ADR-021 point 3)', () => {
  const script = readFileSync(path.join(root, 'scripts', 'render-stills.mjs'), 'utf8');

  it.each(SCENE_NAMES)('%s: the renderer photographs it at the size the pages expect', (name) => {
    const [w, h] = scenes[name].size;
    expect(script).toMatch(new RegExp(`['"]?${name}['"]?: \\[${w}, ${h}\\]`));
  });

  it.each(SCENE_NAMES)('%s: AVIF and WebP exist at 1x and 2x', (name) => {
    const [w] = scenes[name].size;
    for (const width of [w, w * 2])
      for (const ext of ['avif', 'webp'])
        expect(() =>
          readFileSync(path.join(root, 'public', 'illustrations', `${name}-${width}.${ext}`)),
        ).not.toThrow();
  });

  it.each(SCENE_NAMES)('%s: says in words what it shows', (name) => {
    expect(scenes[name].alt.length).toBeGreaterThan(30);
  });
});
