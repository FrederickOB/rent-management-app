import { site } from '../site.config';

/** The mark: a roof over a gold bar, the paid-until bar. Decoration beside the name. */
export function LogoMark({ className = 'size-8' }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path
        d="M8 15.5 16 8.5l8 7V24H8z"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <rect x="11" y="18.6" width="10" height="2.8" rx="1.4" fill="var(--highlight)" />
    </svg>
  );
}

export function Logo({ tone = 'light' }: { readonly tone?: 'light' | 'hero' }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span
        className={`font-display text-[1.125rem] whitespace-nowrap ${tone === 'hero' ? 'text-white' : 'text-foreground'}`}
        style={{ fontWeight: 600 }}
      >
        {site.name}
      </span>
    </span>
  );
}
