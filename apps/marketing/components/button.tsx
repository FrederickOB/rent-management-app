import Link from 'next/link';
import type { ReactNode } from 'react';

type Variant = 'gold' | 'primary' | 'ghost-hero' | 'outline';

const styles: Record<Variant, string> = {
  gold: 'btn-gold',
  primary: 'bg-primary text-primary-foreground hover:bg-hero',
  'ghost-hero': 'text-white ring-1 ring-inset ring-white/30 hover:bg-white/10',
  outline: 'bg-card text-foreground ring-1 ring-inset ring-foreground/15 hover:bg-muted',
};

interface Props {
  readonly href: string;
  readonly children: ReactNode;
  readonly variant?: Variant;
  readonly external?: boolean;
  readonly className?: string;
}

/** A link that looks like a button: 48 px tall, a hover that changes colour, a press that sinks. */
export function ButtonLink({
  href,
  children,
  variant = 'primary',
  external = false,
  className = '',
}: Props) {
  const classes = `press inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--radius-control)] px-5 text-[0.95rem] font-medium ${styles[variant]} ${className}`;
  if (external)
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

export function Arrow() {
  return (
    <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
      <path
        d="M4 10h11m-4-4 4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.6 11.6 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z"
      />
    </svg>
  );
}
