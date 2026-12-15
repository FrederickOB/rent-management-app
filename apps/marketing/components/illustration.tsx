import { scenes, type SceneName } from './three/scene-meta';

/**
 * A 3D illustration as a still (ADR-021 point 3): AVIF where the browser takes it, WebP
 * otherwise, at 1x and 2x. The words of `alt` say what the picture shows.
 */
export function Illustration({
  name,
  sizes,
  className = '',
  priority = false,
}: {
  readonly name: SceneName;
  readonly sizes: string;
  readonly className?: string;
  readonly priority?: boolean;
}) {
  const { size, alt } = scenes[name];
  const [w, h] = size;
  const set = (ext: string) =>
    `/illustrations/${name}-${w}.${ext} ${w}w, /illustrations/${name}-${w * 2}.${ext} ${w * 2}w`;
  return (
    <picture>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={`/illustrations/${name}-${w}.webp`}
        width={w}
        height={h}
        alt={alt}
        className={`h-auto w-full select-none ${className}`}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        draggable={false}
      />
    </picture>
  );
}
