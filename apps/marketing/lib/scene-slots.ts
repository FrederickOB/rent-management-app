import type { SceneName } from '../components/three/scene-meta';

/**
 * The illustrations on the current page that may come alive (ADR-021, amended 2026-12-16,
 * decision 3). Each `SceneSlot` registers its box here; the one shared canvas, when the device
 * passes the gate, draws a live scene into every registered box. Imports nothing from three.js,
 * so pages pay nothing for it until the canvas loads.
 */
export interface Slot {
  readonly id: number;
  readonly name: SceneName;
  /** The illustration's box. Carries `data-live` once its scene has been drawn over the still. */
  readonly box: HTMLElement;
  /** The element the scene is drawn over, and which receives the pointer. */
  readonly target: HTMLElement;
}

type Listener = (slots: readonly Slot[]) => void;

let next = 1;
let slots: readonly Slot[] = [];
const listeners = new Set<Listener>();

const tell = () => listeners.forEach((listener) => listener(slots));

export function registerSlot(name: SceneName, box: HTMLElement, target: HTMLElement): () => void {
  const slot: Slot = { id: next, name, box, target };
  next += 1;
  slots = [...slots, slot];
  tell();
  return () => {
    slots = slots.filter((s) => s !== slot);
    delete slot.box.dataset.live;
    tell();
  };
}

export function currentSlots(): readonly Slot[] {
  return slots;
}

export function watchSlots(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Puts every still back: the live scenes have gone (reduced motion, too slow, an error). */
export function showAllStills(): void {
  for (const slot of slots) delete slot.box.dataset.live;
}
