'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * How it works, in three steps (M17 plan 3.2, section 3). On a wide screen the picture stays
 * pinned while the steps scroll past it, and the frame for the step in view cross-fades in.
 * On a phone each step carries its own picture. Without script, every step and picture shows.
 */
export function Steps({
  steps,
}: {
  readonly steps: readonly {
    readonly title: string;
    readonly body: ReactNode;
    readonly picture: ReactNode;
  }[];
}) {
  const [current, setCurrent] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setCurrent(Number((entry.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    refs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-16">
      <ol className="space-y-6 lg:space-y-32 lg:py-24">
        {steps.map((step, i) => (
          <li
            key={step.title}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-step={i}
            className={`rounded-[var(--radius-sheet)] border bg-card p-6 transition-colors duration-300 md:p-8 ${
              current === i ? 'border-primary/40' : 'border-border'
            }`}
          >
            <p
              className={`font-mono text-sm transition-colors duration-300 ${
                current === i ? 'text-primary' : 'text-muted-foreground'
              }`}
            >
              Step {i + 1}
            </p>
            <h3
              className="font-display mt-2 text-xl text-foreground md:text-2xl"
              style={{ fontWeight: 600 }}
            >
              {step.title}
            </h3>
            <div className="mt-3 text-[1.02rem] leading-relaxed text-muted-foreground">
              {step.body}
            </div>
            <div className="mt-6 overflow-hidden rounded-[var(--radius-card)] bg-muted lg:hidden">
              {step.picture}
            </div>
          </li>
        ))}
      </ol>
      <div className="hidden lg:block">
        <div className="sticky top-[20vh]">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-sheet)] bg-muted">
            {steps.map((step, i) => (
              <div
                key={step.title}
                className="frame absolute inset-0 p-6"
                data-current={current === i ? '' : undefined}
                aria-hidden={current !== i}
              >
                {step.picture}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
