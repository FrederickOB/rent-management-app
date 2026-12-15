'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { canRun3d, readDeviceSigns } from '../lib/can-run-3d';
import { Illustration } from './illustration';

/**
 * The home page's hero illustration (ADR-021 point 2). The still is the page's largest image and
 * is painted first, on every device. Only after the page has loaded, and only on a device that
 * passes the gate, the live scene is fetched and fades in over it once its first frames are
 * drawn. If the scene fails or cannot keep up, the still simply stays.
 */
const Stage = dynamic(() => import('./three/stage').then((m) => m.Stage), { ssr: false });

type State = 'still' | 'loading' | 'live';

export function Hero3D({ sizes }: { readonly sizes: string }) {
  const [state, setState] = useState<State>('still');
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      const signs = readDeviceSigns();
      // `?scene=live` skips the network and memory signs, for tests and demos. Reduced motion
      // and WebGL 2 still decide.
      const forced = new URLSearchParams(window.location.search).get('scene') === 'live';
      const judged = forced ? { webgl2: signs.webgl2, reducedMotion: signs.reducedMotion } : signs;
      if (canRun3d(judged).run) setState('loading');
    };
    const idle = () => {
      if (typeof window.requestIdleCallback === 'function')
        window.requestIdleCallback(start, { timeout: 2500 });
      else setTimeout(start, 1200);
    };
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', idle);
    };
  }, []);

  // Stop drawing while the hero is scrolled away: battery matters on a phone.
  useEffect(() => {
    if (state === 'still' || !box.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry?.isIntersecting ?? true),
      { threshold: 0.05 },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [state]);

  return (
    <div ref={box} className="relative aspect-[4/3] w-full" data-hero-scene={state}>
      <div
        className={`transition-opacity duration-500 ${state === 'live' ? 'opacity-0' : 'opacity-100'}`}
      >
        <Illustration name="hero" sizes={sizes} priority />
      </div>
      {state !== 'still' && (
        <SceneErrorBoundary onError={() => setState('still')}>
          <div
            className="scene-canvas absolute inset-0"
            data-ready={state === 'live' ? '' : undefined}
          >
            <Stage
              scene="hero"
              live
              paused={!visible}
              onReady={() => setState('live')}
              onSlow={() => setState('still')}
            />
          </div>
        </SceneErrorBoundary>
      )}
    </div>
  );
}

class SceneErrorBoundary extends Component<
  { readonly children: ReactNode; readonly onError: () => void },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
