'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { clay } from './palette';
import type { SceneName } from './scene-meta';
import { drawings, SceneFloor } from './scenes';

/**
 * The stage every scene stands on: camera, light and renderer (ADR-021). The same stage draws
 * the live hero and photographs the stills, so the two always match.
 */

interface StageProps {
  readonly scene: SceneName;
  readonly live: boolean;
  /** Called once the scene has drawn a few frames: the moment the still may give way. */
  readonly onReady?: () => void;
  /** Called if the device cannot keep up (ADR-021 point 2); the still takes over again. */
  readonly onSlow?: () => void;
  /** Stops drawing while the scene is off screen. */
  readonly paused?: boolean;
  readonly className?: string;
}

function Aim({ target }: { readonly target: readonly [number, number, number] }) {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    camera.lookAt(target[0], target[1], target[2]);
    camera.updateProjectionMatrix();
  }, [camera, target]);
  return null;
}

/** Signals readiness after the first frames, and gives up if frames are too slow for too long. */
function Watch({
  onReady,
  onSlow,
}: {
  readonly onReady?: () => void;
  readonly onSlow?: () => void;
}) {
  const frames = useRef(0);
  const elapsed = useRef(0);
  const told = useRef(false);
  const judged = useRef(false);
  useFrame((_, delta) => {
    frames.current += 1;
    elapsed.current += delta;
    if (!told.current && frames.current >= 3) {
      told.current = true;
      onReady?.();
    }
    // Two seconds in: fewer than 24 frames a second on average means this phone is struggling.
    if (!judged.current && elapsed.current > 2) {
      judged.current = true;
      if (frames.current / elapsed.current < 24) onSlow?.();
    }
  });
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

export function Stage({ scene, live, onReady, onSlow, paused = false, className }: StageProps) {
  const definition = drawings[scene];
  const { camera } = definition;
  const objectScene = 'floor' in definition && definition.floor === 'shadow';
  return (
    <Canvas
      className={className}
      flat
      shadows
      dpr={live ? [1, 1.75] : 2}
      frameloop={paused ? 'never' : 'always'}
      gl={{
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: !live,
        powerPreference: 'high-performance',
      }}
      camera={{ position: [...camera.position], fov: camera.fov, near: 0.1, far: 100 }}
      aria-hidden
    >
      <Aim target={camera.target} />
      <hemisphereLight args={['#FFF4DE', '#8FB3A3', 1.25]} />
      <directionalLight
        position={[6, 11, 7]}
        intensity={2.1}
        color="#FFF1D6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-bias={-0.0004}
        shadow-radius={6}
      />
      <directionalLight position={[-7, 4, -3]} intensity={0.45} color="#BFE3D8" />
      <ambientLight intensity={0.18} color={clay.mintSoft} />
      {definition.render(live)}
      {objectScene && <SceneFloor />}
      {live ? <Watch onReady={onReady} onSlow={onSlow} /> : <StillReady />}
    </Canvas>
  );
}
