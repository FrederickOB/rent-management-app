'use client';

import { PerspectiveCamera, View } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  clamp,
  damp,
  dragYawFor,
  emptyInput,
  pointerOffset,
  rigGoal,
  scrollProgress,
  type SlotInput,
} from '../../lib/scene-motion';
import { currentSlots, watchSlots, type Slot } from '../../lib/scene-slots';
import { drawings, SceneFloor } from './scenes';
import { StageLights } from './stage';

/**
 * Every 3D illustration on the page, live, through one canvas (ADR-021, amended 2026-12-16,
 * decisions 3 and 5). One WebGL context draws each scene into its illustration's box (drei's
 * View), so a page of thirteen scenes costs one context, not thirteen.
 *
 * What keeps a phone cool:
 * - only scenes on (or about to come on) screen are drawn; with none, or with the tab hidden, the
 *   canvas stops drawing altogether;
 * - phones and tablets draw at most 30 frames a second, at a lower pixel ratio, without
 *   antialiasing and with smaller shadow maps;
 * - the floor shadows are drawn once, not every frame;
 * - if fewer than 24 frames a second arrive over any two seconds on screen, the canvas gives up
 *   and the stills come back for the rest of the visit (ADR-021 point 2).
 */

const SLOW_FPS = 24;
const JUDGE_SECONDS = 2;
/** Longer than this between two frames is a gap (hidden tab, pause), not a slow frame. */
const MAX_STEADY_FRAME = 0.25;

export function LiveCanvas({ onSlow }: { readonly onSlow: () => void }) {
  const [slots, setSlots] = useState(currentSlots);
  useEffect(() => watchSlots(setSlots), []);

  const coarse = useMemo(() => window.matchMedia('(pointer: coarse)').matches, []);
  const shown = useShownSlots(slots);
  const tabShown = useTabShown();
  const paused = !tabShown || shown.size === 0;

  return (
    <Canvas
      className="live-canvas"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 40,
      }}
      flat
      shadows
      frameloop="demand"
      dpr={coarse ? [1, 1.5] : [1, 1.75]}
      gl={{ alpha: true, antialias: !coarse, powerPreference: 'default' }}
      aria-hidden
    >
      <Driver paused={paused} interval={coarse ? 30 : 0} />
      <Clear />
      <Watch onSlow={onSlow} />
      {slots.map((slot, i) => (
        <SlotView
          key={slot.id}
          slot={slot}
          index={i + 2}
          active={shown.has(slot.id)}
          shadowMap={coarse ? 512 : 1024}
        />
      ))}
    </Canvas>
  );
}

/** The slots whose boxes are on screen, or within a little of it, so a scene is ready as it arrives. */
function useShownSlots(slots: readonly Slot[]): ReadonlySet<number> {
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const byTarget = new Map(slots.map((s) => [s.target, s.id]));
    const observer = new IntersectionObserver(
      (entries) =>
        setShown((before) => {
          const after = new Set(before);
          for (const entry of entries) {
            const id = byTarget.get(entry.target as HTMLElement);
            if (id === undefined) continue;
            if (entry.isIntersecting) after.add(id);
            else after.delete(id);
          }
          return after;
        }),
      { rootMargin: '15% 0px' },
    );
    slots.forEach((s) => observer.observe(s.target));
    return () => {
      observer.disconnect();
      setShown(new Set());
    };
  }, [slots]);
  return shown;
}

function useTabShown(): boolean {
  const [shown, setShown] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const read = () => setShown(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  return shown;
}

/**
 * Asks for frames: every display frame on a computer, at most one every 30 ms (30 a second) on a
 * phone, none at all while paused. Pausing wipes the canvas, so no scene is left behind on it.
 */
function Driver({ paused, interval }: { readonly paused: boolean; readonly interval: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (paused) {
      gl.setRenderTarget(null);
      gl.setScissorTest(false);
      gl.clear(true, true, true);
      return;
    }
    let raf = 0;
    let last = -Infinity;
    const tick = (now: number) => {
      if (now - last >= interval) {
        last = now;
        invalidate();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, interval, invalidate, gl]);
  return null;
}

/** Wipes the whole canvas before the scenes draw into their boxes, so a scrolled scene leaves no trail. */
function Clear() {
  useFrame(({ gl }) => {
    gl.setRenderTarget(null);
    gl.setScissorTest(false);
    gl.clear(true, true, true);
  }, 1);
  return null;
}

/** Gives up, putting the stills back, if frames come too slowly for too long (ADR-021 point 2). */
function Watch({ onSlow }: { readonly onSlow: () => void }) {
  const frames = useRef(0);
  const elapsed = useRef(0);
  const gaveUp = useRef(false);
  useFrame((_, delta) => {
    // A frame after a gap (the tab was hidden, or nothing was on screen) says nothing about this
    // device's speed. Judge only steady frames.
    if (gaveUp.current || document.visibilityState === 'hidden' || delta > MAX_STEADY_FRAME) return;
    frames.current += 1;
    elapsed.current += delta;
    if (elapsed.current < JUDGE_SECONDS) return;
    if (frames.current / elapsed.current < SLOW_FPS) {
      gaveUp.current = true;
      onSlow();
    }
    frames.current = 0;
    elapsed.current = 0;
  });
  return null;
}

function SlotView({
  slot,
  index,
  active,
  shadowMap,
}: {
  readonly slot: Slot;
  readonly index: number;
  readonly active: boolean;
  readonly shadowMap: number;
}) {
  const track = useMemo(() => ({ current: slot.target }), [slot.target]);
  return (
    <View track={track} index={index} visible={active}>
      <LiveScene slot={slot} active={active} shadowMap={shadowMap} />
    </View>
  );
}

/**
 * One scene, its own camera and light, and the rig that moves the camera: a slow sway of its own,
 * a turn toward the pointer or a tap, a drag that springs back, and a swing as the page scrolls.
 */
function LiveScene({
  slot,
  active,
  shadowMap,
}: {
  readonly slot: Slot;
  readonly active: boolean;
  readonly shadowMap: number;
}) {
  const definition = drawings[slot.name];
  const objectScene = 'floor' in definition && definition.floor === 'shadow';
  const camera = useRef<THREE.PerspectiveCamera>(null);
  const root = useRef<THREE.Group>(null);
  const input = useRef<SlotInput>(emptyInput());
  const pose = useRef({ yaw: 0, pitch: 0, dolly: 1 });
  const at = useMemo(() => new THREE.Spherical(), []);
  const drawn = useRef(0);

  const { target, base } = useMemo(() => {
    const t = new THREE.Vector3(...definition.camera.target);
    const offset = new THREE.Vector3(...definition.camera.position).sub(t);
    return { target: t, base: new THREE.Spherical().setFromVector3(offset) };
  }, [definition]);
  const phase = slot.id * 1.7;

  useEffect(() => listen(slot.target, input.current), [slot.target]);

  useFrame(({ clock }, delta) => {
    const cam = camera.current;
    if (!active || !cam || !root.current) return;
    // A picture that its section has faded out (the steps' cross-fade) is not drawn.
    const hidden = slot.box.closest('[aria-hidden="true"]') !== null;
    root.current.visible = !hidden;
    if (hidden) return;

    const box = slot.target.getBoundingClientRect();
    const goal = rigGoal({
      time: clock.elapsedTime,
      phase,
      input: input.current,
      scroll: scrollProgress(box.top, box.height, window.innerHeight),
    });
    const dt = Math.min(delta, 0.1);
    const follow = input.current.dragging ? 18 : 4;
    const p = pose.current;
    p.yaw = damp(p.yaw, goal.yaw, follow, dt);
    p.pitch = damp(p.pitch, goal.pitch, 4, dt);
    p.dolly = damp(p.dolly, goal.dolly, 4, dt);

    at.set(base.radius * p.dolly, clamp(base.phi - p.pitch, 0.2, 1.45), base.theta + p.yaw);
    cam.position.setFromSpherical(at).add(target);
    cam.lookAt(target);

    drawn.current += 1;
    if (drawn.current === 2) slot.box.dataset.live = '';
  });

  return (
    <>
      <PerspectiveCamera
        ref={camera}
        makeDefault
        position={[...definition.camera.position]}
        fov={definition.camera.fov}
        near={0.1}
        far={100}
      />
      <StageLights shadowMap={shadowMap} />
      <group ref={root}>
        {definition.render(true)}
        {objectScene && <SceneFloor live />}
      </group>
    </>
  );
}

/**
 * Follows the pointer over one illustration. A finger may drag sideways to turn the scene; an
 * upward or downward swipe still scrolls the page (`touch-action: pan-y`).
 */
function listen(el: HTMLElement, input: SlotInput): () => void {
  let startX = 0;
  const read = (e: PointerEvent) => {
    const box = el.getBoundingClientRect();
    const at = pointerOffset(e.clientX, e.clientY, box);
    input.x = at.x;
    input.y = at.y;
    if (input.dragging) input.dragYaw = dragYawFor(e.clientX - startX, box.width);
  };
  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') input.over = true;
    read(e);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') input.over = true;
    read(e);
  };
  const leave = () => {
    if (!input.dragging) input.over = false;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'mouse') e.preventDefault(); // no text selection while dragging
    input.dragging = true;
    input.over = true;
    startX = e.clientX;
    read(e);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // The pointer has already gone; nothing to capture.
    }
  };
  const up = (e: PointerEvent) => {
    input.dragging = false;
    input.dragYaw = 0;
    if (e.pointerType === 'touch') input.over = false;
    else {
      const box = el.getBoundingClientRect();
      input.over =
        e.clientX >= box.left &&
        e.clientX <= box.right &&
        e.clientY >= box.top &&
        e.clientY <= box.bottom;
    }
  };

  const before = { touchAction: el.style.touchAction, cursor: el.style.cursor };
  el.style.touchAction = 'pan-y';
  el.style.cursor = 'grab';
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerleave', leave);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  return () => {
    el.style.touchAction = before.touchAction;
    el.style.cursor = before.cursor;
    el.removeEventListener('pointerenter', enter);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerleave', leave);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    Object.assign(input, emptyInput());
  };
}
