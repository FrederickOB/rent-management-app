import Link from 'next/link';
import { NAV } from '../content/navigation';
import { site } from '../site.config';
import { Logo } from './logo';

export function SiteFooter() {
  return (
    <footer className="surface-hero on-hero">
      <div className="mx-auto max-w-7xl px-5 pt-16 pb-10 md:px-8">
        <div className="grid gap-12 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <Logo tone="hero" />
            <p
              className="font-display mt-6 max-w-sm text-balance text-lg leading-snug text-white"
              style={{ fontWeight: 500 }}
            >
              {site.tagline}
            </p>
            <p className="mt-4 max-w-sm text-sm text-hero-muted-foreground">
              Made for landlords and agencies in Ghana: compound houses, flats, shops and offices.
            </p>
          </div>
          <nav aria-label="Footer">
            <h2 className="text-sm text-hero-muted-foreground">The product</h2>
            <ul className="mt-3 space-y-1">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-10 items-center text-white/85 hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div>
            <h2 className="text-sm text-hero-muted-foreground">Talk to us</h2>
            <ul className="mt-3 space-y-1">
              <li>
                <Link
                  href="/pilot/"
                  className="inline-flex min-h-10 items-center text-white/85 hover:text-white"
                >
                  Join the pilot
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy/"
                  className="inline-flex min-h-10 items-center text-white/85 hover:text-white"
                >
                  Privacy
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-14 flex flex-col gap-2 border-t border-white/10 pt-6 text-xs text-hero-muted-foreground sm:flex-row sm:justify-between">
          <p>© {site.name}. Figures shown on this site are sample data, not customer results.</p>
          <p>No cookies. No tracking.</p>
        </div>
      </div>
    </footer>
  );
}
