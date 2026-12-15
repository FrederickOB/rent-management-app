'use client';

import { useEffect, useState } from 'react';
import { Stage } from '../../components/three/stage';
import { scenes, type SceneName } from '../../components/three/scene-meta';

/**
 * One scene, alone, at its still's size, for scripts/render-stills.mjs to photograph.
 * This page exists only when RENDER_SCENES=1 (next.config.ts); it is never exported.
 */
export default function ScenePage() {
  const [name, setName] = useState<SceneName | null>(null);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('name');
    if (asked && asked in scenes) setName(asked as SceneName);
  }, []);
  if (!name) return null;
  const [width, height] = scenes[name].size;
  return (
    <div style={{ width, height, background: 'transparent' }}>
      <style>{'html,body{background:transparent!important}'}</style>
      <Stage scene={name} live={false} />
    </div>
  );
}
