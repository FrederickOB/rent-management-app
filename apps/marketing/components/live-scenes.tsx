'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { canRun3d, readDeviceSigns } from '../lib/can-run-3d';
import { currentSlots, showAllStills, watchSlots } from '../lib/scene-slots';

/**
 * Brings the page's 3D illustrations to life (ADR-021, amended 2026-12-16, decisions 2, 3 and 5).
 *
 * Every illustration is painted first as its still, on every device. Only after the page has
 * loaded, and only on a device that passes the gate, one shared canvas is fetched; it draws a
 * live scene over each illustration as it comes on screen. If the canvas fails, the device
 * cannot keep up, or the visitor turns on "reduce motion", the canvas goes and the stills stay
 * for the rest of the visit.
 */
const LiveCanvas = dynamic(() => import('./three/live-canvas').then((m) => m.LiveCanvas), {
  ssr: false,
});

type State = 'off' | 'on' | 'given-up';

export function LiveScenes() {
  const [state, setState] = useState<State>('off');
  const [any, setAny] = useState(false);

  useEffect(() => {
    setAny(currentSlots().length > 0);
    return watchSlots((slots) => setAny(slots.length > 0));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      const signs = readDeviceSigns();
      // `?scene=live` skips the network and memory signs, for tests and demos. Reduced motion
      // and WebGL 2 still decide.
      const forced = new URLSearchParams(window.location.search).get('scene') === 'live';
      const judged = forced ? { webgl2: signs.webgl2, reducedMotion: signs.reducedMotion } : signs;
      if (canRun3d(judged).run) setState((s) => (s === 'off' ? 'on' : s));
    };
    const idle = () => {
      if (typeof window.requestIdleCallback === 'function')
        window.requestIdleCallback(start, { timeout: 2500 });
      else setTimeout(start, 1200);
    };
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });

    // Turning on "reduce motion" mid-visit puts the stills back at once.
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onReduce = () => {
      if (reduce.matches) setState('given-up');
    };
    reduce.addEventListener('change', onReduce);
    return () => {
      cancelled = true;
      window.removeEventListener('load', idle);
      reduce.removeEventListener('change', onReduce);
    };
  }, []);

  useEffect(() => {
    if (state === 'given-up') showAllStills();
  }, [state]);

  if (state !== 'on' || !any) return null;
  return (
    <CanvasErrorBoundary onError={() => setState('given-up')}>
      <LiveCanvas onSlow={() => setState('given-up')} />
    </CanvasErrorBoundary>
  );
}

class CanvasErrorBoundary extends Component<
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
