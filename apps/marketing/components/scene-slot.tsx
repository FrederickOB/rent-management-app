import { Illustration } from './illustration';
import { SceneTarget } from './scene-target';
import type { SceneName } from './three/scene-meta';

/**
 * A 3D illustration (ADR-021, amended 2026-12-16, decision 3). The still is what the server sends,
 * what every visitor sees first, and what screen readers read. On a device that passes the gate,
 * the shared live canvas (components/live-scenes.tsx) draws the same scene over it, moving, and
 * the still steps back once the scene is drawn. Reduced motion, a slow device or an error leaves
 * the still.
 *
 * A server component: only the small `SceneTarget` runs in the browser.
 */
export function SceneSlot({
  name,
  sizes,
  priority = false,
}: {
  readonly name: SceneName;
  readonly sizes: string;
  readonly priority?: boolean;
}) {
  return (
    <div className="scene-slot relative" data-scene={name}>
      <div className="scene-still">
        <Illustration name={name} sizes={sizes} priority={priority} />
      </div>
      <SceneTarget name={name} />
    </div>
  );
}
