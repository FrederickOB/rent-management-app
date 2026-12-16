'use client';

import { useFrame } from '@react-three/fiber';
import { useRef, type ReactNode } from 'react';
import type * as THREE from 'three';

/**
 * Small, looping movements for the live scenes (ADR-021, amended 2026-12-16, decision 5). Each is
 * a plain group when `live` is false, so a still is drawn exactly as it was before: the movement
 * exists only in the browser, never in a photograph.
 */

type Axis = 'x' | 'y' | 'z';

/** Rises and falls gently. */
export function Bob({
  live,
  amplitude = 0.05,
  speed = 1.2,
  phase = 0,
  children,
}: {
  readonly live: boolean;
  readonly amplitude?: number;
  readonly speed?: number;
  readonly phase?: number;
  readonly children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!live || !ref.current) return;
    ref.current.position.y = Math.sin(clock.elapsedTime * speed + phase) * amplitude;
  });
  return <group ref={ref}>{children}</group>;
}

/** Rocks to and fro about one axis through its own origin. */
export function Sway({
  live,
  amount = 0.08,
  speed = 0.9,
  phase = 0,
  axis = 'y',
  children,
}: {
  readonly live: boolean;
  readonly amount?: number;
  readonly speed?: number;
  readonly phase?: number;
  readonly axis?: Axis;
  readonly children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!live || !ref.current) return;
    ref.current.rotation[axis] = Math.sin(clock.elapsedTime * speed + phase) * amount;
  });
  return <group ref={ref}>{children}</group>;
}

/** Turns steadily about one axis through its own origin: a coin spinning or rolling. */
export function Spin({
  live,
  speed = 1.5,
  axis = 'y',
  children,
}: {
  readonly live: boolean;
  readonly speed?: number;
  readonly axis?: Axis;
  readonly children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!live || !ref.current) return;
    ref.current.rotation[axis] = clock.elapsedTime * speed;
  });
  return <group ref={ref}>{children}</group>;
}

/**
 * Travels along a straight line, from start to end, again and again, growing in at the start and
 * shrinking away at the end, starting from `at` (0 to 1) along the line. A still stands at `rest`.
 */
export function Glide({
  live,
  from,
  to,
  at,
  rest,
  period = 4,
  children,
}: {
  readonly live: boolean;
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
  readonly at: number;
  /** Where the still draws it: its place in the original drawing, which may be just off the line. */
  readonly rest: readonly [number, number, number];
  readonly period?: number;
  readonly children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  const place = (g: THREE.Group, t: number) => {
    g.position.set(
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
      from[2] + (to[2] - from[2]) * t,
    );
  };
  useFrame(({ clock }) => {
    if (!live || !ref.current) return;
    const t = (at + clock.elapsedTime / period) % 1;
    place(ref.current, t);
    const edge = Math.min(t, 1 - t) / 0.1;
    ref.current.scale.setScalar(Math.min(1, edge));
  });
  return (
    <group ref={ref} position={[...rest]}>
      {children}
    </group>
  );
}
