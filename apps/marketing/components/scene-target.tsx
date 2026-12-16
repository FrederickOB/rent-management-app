'use client';

import { useEffect, useRef } from 'react';
import { registerSlot } from '../lib/scene-slots';
import type { SceneName } from './three/scene-meta';

/**
 * The part of a `SceneSlot` that runs in the browser: the box the live scene is drawn over and
 * that receives the pointer. It registers itself, and its slot, with the shared canvas.
 */
export function SceneTarget({ name }: { readonly name: SceneName }) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = target.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    return registerSlot(name, box, el);
  }, [name]);
  return <div ref={target} className="scene-target absolute inset-0" aria-hidden />;
}
