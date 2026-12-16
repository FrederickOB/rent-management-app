'use client';

import { motion } from '@rent/tokens';
import { Fragment, useEffect, useState, type ComponentType } from 'react';
import type { ParticleTextProps } from './ParticleText';

/*
 * The hero title gathers from particles once, on load, then settles into ordinary text (ADR-021,
 * amended 2026-12-16). The only motion on the site that is neither CSS nor the 3D hero.
 *
 * - Word by word: ParticleText draws one line, and the title wraps. Each word is its own box, so
 *   the words wrap and balance exactly as the heading's text does, and each has its own canvas.
 * - The server HTML, and every visitor who asks for reduced motion, get the plain words and no
 *   canvas. The canvases come only after the browser says motion is welcome, in a chunk of its own.
 * - The particles gather, then cross-fade into the real text and the canvases are removed, so
 *   nothing keeps running. All of it fits in the motion limit from packages/tokens (800 ms).
 *   Nothing moves under the pointer, which passes straight through.
 * - The words keep their place in the layout throughout, so nothing around them moves, and
 *   assistive technology reads them once, from the text; the canvases are hidden from it.
 */

const REDUCE = '(prefers-reduced-motion: reduce)';
const { fast, slow } = motion.duration;
/** When the cross-fade to text starts, so that it ends at the motion limit. */
const REST_AT = motion.limit - fast;

type Stage = 'text' | 'gather' | 'rest' | 'done';

export function ParticleWords({ text }: { text: string }) {
  const [Particles, setParticles] = useState<ComponentType<ParticleTextProps> | null>(null);
  const [stage, setStage] = useState<Stage>('text');

  useEffect(() => {
    const query = window.matchMedia(REDUCE);
    if (query.matches) return;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const settle = () => {
      setStage('rest');
      timers.push(setTimeout(() => alive && setStage('done'), fast));
    };
    void import('./ParticleText').then((module) => {
      if (!alive || query.matches) return;
      setParticles(() => module.default);
      setStage('gather');
      timers.push(setTimeout(() => alive && settle(), REST_AT));
    });
    const onChange = () => query.matches && settle();
    query.addEventListener('change', onChange);
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      query.removeEventListener('change', onChange);
    };
  }, []);

  const fade = { transition: `opacity ${fast}ms var(--ease-settle)` };
  const showCanvas = Particles !== null && (stage === 'gather' || stage === 'rest');
  const words = text.split(' ');

  return words.map((word, i) => (
    <Fragment key={i}>
      {i > 0 ? ' ' : null}
      <span className="relative inline-block">
        <span style={{ ...fade, opacity: stage === 'gather' ? 0 : 1 }}>{word}</span>
        {showCanvas ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-[0.3em] -inset-y-[0.15em]"
            style={{ ...fade, opacity: stage === 'rest' ? 0 : 1 }}
          >
            <Particles
              text={word}
              fontSize="1em"
              fontWeight={500}
              particleSize={1.5}
              density={3}
              glow={false}
              highlightColor="currentColor"
              intro="gather"
              scatter={40}
              gatherDuration={slow}
              stagger={fast}
              clickBurst={false}
              pointerRepel={0}
              idleDrift={0}
              style={{ minHeight: 0 }}
            />
          </span>
        ) : null}
      </span>
    </Fragment>
  ));
}
