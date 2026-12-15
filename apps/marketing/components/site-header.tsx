'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { NAV } from '../content/navigation';
import { site } from '../site.config';
import { ButtonLink } from './button';
import { Logo } from './logo';

/**
 * The header. Over a hero it starts clear with white words and turns into a light bar once the
 * page scrolls; on other pages it is the light bar from the start. Below 1024 px the links fold
 * behind a Menu button.
 */
export function SiteHeader({ overHero = false }: { readonly overHero?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const clear = overHero && !scrolled && !open;
  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow] duration-300 ${
        clear ? 'on-hero bg-transparent' : 'bg-card shadow-[0_1px_0_var(--border)]'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 md:h-[4.5rem] md:px-8">
        <Link href="/" aria-label={`${site.name} home`} className="rounded-md">
          <Logo tone={clear ? 'hero' : 'light'} />
        </Link>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`rounded-lg px-3 py-2 text-[0.92rem] font-medium transition-colors ${
                    clear
                      ? 'text-white/85 hover:bg-white/10 hover:text-white'
                      : 'text-foreground/75 hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <span className="hidden sm:block">
            <ButtonLink
              href="/pilot/"
              variant={clear ? 'ghost-hero' : 'primary'}
              className="min-h-11 whitespace-nowrap"
            >
              Join the pilot
            </ButtonLink>
          </span>
          <button
            type="button"
            className={`inline-flex size-11 items-center justify-center rounded-lg lg:hidden ${clear ? 'text-white hover:bg-white/10' : 'text-foreground hover:bg-muted'}`}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((o) => !o)}
          >
            <span className="sr-only">{open ? 'Close menu' : 'Menu'}</span>
            <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
              {open ? (
                <path
                  d="M6 6l12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <div id="mobile-menu" className="menu-panel border-t border-border bg-card lg:hidden">
          <nav aria-label="Main" className="mx-auto max-w-7xl px-5 py-3">
            <ul className="flex flex-col">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium hover:bg-muted"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <ButtonLink href="/pilot/" variant="primary" className="mt-3 mb-2 w-full">
              Join the pilot
            </ButtonLink>
          </nav>
        </div>
      )}
    </header>
  );
}
