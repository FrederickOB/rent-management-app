'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { clay } from './palette';
import type { SceneName } from './scene-meta';
import { drawings, SceneFloor } from './scenes';

/**
 * The stage the stills are photographed on (ADR-021 point 3, scripts/render-stills.mjs). The live
 * canvas (live-canvas.tsx) uses the same lights and the same scene code, so a still and its live
 * scene always match.
 */

/** Light for every scene: warm sun from the front right, a cool fill, a soft sky. */
export function StageLights({ shadowMap }: { readonly shadowMap: number }) {
  return (
    <>
      <hemisphereLight args={['#FFF4DE', '#8FB3A3', 1.25]} />
      <directionalLight
        position={[6, 11, 7]}
        intensity={2.1}
        color="#FFF1D6"
        castShadow
        shadow-mapSize={[shadowMap, shadowMap]}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-bias={-0.0004}
        shadow-radius={6}
      />
      <directionalLight position={[-7, 4, -3]} intensity={0.45} color="#BFE3D8" />
      <ambientLight intensity={0.18} color={clay.mintSoft} />
    </>
  );
}

function Aim({ target }: { readonly target: readonly [number, number, number] }) {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    camera.lookAt(target[0], target[1], target[2]);
    camera.updateProjectionMatrix();
  }, [camera, target]);
  return null;
}

/** Tells the still renderer (scripts/render-stills.mjs) the scene is drawn. */
function StillReady() {
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current === 6) (window as Window & { __sceneReady?: boolean }).__sceneReady = true;
  });
  return null;
}

export function Stage({
  scene,
  className,
}: {
  readonly scene: SceneName;
  readonly className?: string;
}) {
  const definition = drawings[scene];
  const { camera } = definition;
  const objectScene = 'floor' in definition && definition.floor === 'shadow';
  return (
    <Canvas
      className={className}
      flat
      shadows
      dpr={2}
      gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
      camera={{ position: [...camera.position], fov: camera.fov, near: 0.1, far: 100 }}
      aria-hidden
    >
      <Aim target={camera.target} />
      <StageLights shadowMap={2048} />
      {definition.render(false)}
      {objectScene && <SceneFloor />}
      <StillReady />
    </Canvas>
  );
}
