/**
 * How a live 3D illustration answers the visitor (ADR-021, amended 2026-12-16, decisions 3 and 5):
 * it sways a little on its own, turns toward the pointer or a tap, follows a drag and springs
 * back, and swings slightly as the page scrolls past it. Pure arithmetic, so it is tested without
 * a browser or WebGL; components/three/live-canvas.tsx applies it to each scene's camera.
 *
 * Angles are radians. `yaw` turns the camera around the scene's upright axis; `pitch` raises it.
 */

/** What the visitor is doing to one illustration. */
export interface SlotInput {
  /** The pointer is over the illustration (or a finger is down on it). */
  over: boolean;
  /** Pointer position across the illustration, -1 (left, top) to 1 (right, bottom). */
  x: number;
  y: number;
  /** A drag is in progress. */
  dragging: boolean;
  /** How far the drag has turned the scene, already clamped. */
  dragYaw: number;
}

export const emptyInput = (): SlotInput => ({
  over: false,
  x: 0,
  y: 0,
  dragging: false,
  dragYaw: 0,
});

/** The furthest the scene turns for each cause. Small: the scenes are composed for one view. */
export const LIMITS = {
  idleYaw: 0.06,
  idlePitch: 0.02,
  pointerYaw: 0.3,
  pointerPitch: 0.1,
  dragYaw: 0.9,
  scrollYaw: 0.22,
  scrollDolly: 0.06,
} as const;

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Moves `current` toward `target` by an exponential ease that does not depend on the frame rate:
 * a phone drawing 30 frames a second and a laptop drawing 60 end in the same place.
 */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * Math.max(0, dt));
}

/** Where a point lies across a box, from -1 to 1 on each axis, clamped. */
export function pointerOffset(
  clientX: number,
  clientY: number,
  box: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
): { x: number; y: number } {
  if (box.width <= 0 || box.height <= 0) return { x: 0, y: 0 };
  return {
    x: clamp(((clientX - box.left) / box.width) * 2 - 1, -1, 1),
    y: clamp(((clientY - box.top) / box.height) * 2 - 1, -1, 1),
  };
}

/** The scene's turn for a horizontal drag of `dx` pixels across a box `width` wide, clamped. */
export function dragYawFor(dx: number, width: number): number {
  if (width <= 0) return 0;
  return clamp((dx / width) * Math.PI * 0.8, -LIMITS.dragYaw, LIMITS.dragYaw);
}

/**
 * How far an element has travelled through the viewport: -1 as it enters at the bottom, 0 when
 * centred, 1 as it leaves at the top. Clamped beyond those.
 */
export function scrollProgress(top: number, height: number, viewportHeight: number): number {
  const span = viewportHeight / 2 + height / 2;
  if (span <= 0) return 0;
  const centre = top + height / 2;
  return clamp((viewportHeight / 2 - centre) / span, -1, 1);
}

/** Where the camera wants to be this frame, as offsets from the scene's composed view. */
export function rigGoal({
  time,
  phase,
  input,
  scroll,
}: {
  readonly time: number;
  readonly phase: number;
  readonly input: SlotInput;
  readonly scroll: number;
}): { yaw: number; pitch: number; dolly: number } {
  const idleYaw = Math.sin(time * 0.35 + phase) * LIMITS.idleYaw;
  const idlePitch = Math.sin(time * 0.27 + phase * 1.7) * LIMITS.idlePitch;
  const pointerYaw = input.over ? input.x * LIMITS.pointerYaw : 0;
  // Pointer near the top raises the camera a little, to look down on the scene.
  const pointerPitch = input.over ? -input.y * LIMITS.pointerPitch : 0;
  return {
    yaw: idleYaw + pointerYaw + input.dragYaw - scroll * LIMITS.scrollYaw,
    pitch: idlePitch + pointerPitch,
    dolly: 1 - scroll * LIMITS.scrollDolly,
  };
}
