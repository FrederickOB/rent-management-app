import { cva } from 'class-variance-authority';

/**
 * shadcn's button (M13; ADR-017). Primary actions are evergreen, the same in every company; the
 * company's brand colour marks identity, not actions (ADR-018). `highlight` is the one action on a
 * hero. A danger button reverses or removes something and says so in its label.
 *
 * 44 pixels tall wherever a finger may press, the small size included (M16 plan 4.1); 36, or 32
 * for the small size, on a computer with a mouse (`fine`).
 *
 * On a phone a label longer than the space wraps to a second line and the button grows; from
 * `sm` up it stays on one line, as before. A button that could not wrap pushed two pages wider
 * than a 360-pixel screen.
 *
 * In a module of its own, without `'use client'`, so server components can style a link as a
 * button (link-styles.ts) as well as the client Button.
 */
export const buttonVariants = cva(
  'inline-flex max-w-full items-center justify-center gap-2 rounded-control border font-medium transition-colors sm:whitespace-nowrap',
  {
    variants: {
      variant: {
        primary:
          'border-primary bg-primary text-primary-foreground not-disabled:hover:border-hero not-disabled:hover:bg-hero',
        secondary: 'border-border bg-card text-foreground not-disabled:hover:bg-accent',
        highlight:
          'border-highlight bg-highlight text-highlight-foreground not-disabled:hover:brightness-95',
        danger:
          'border-destructive bg-destructive text-destructive-foreground not-disabled:hover:bg-destructive/90',
        ghost: 'border-transparent bg-transparent text-foreground not-disabled:hover:bg-accent',
      },
      size: {
        md: 'min-h-11 px-4 py-2 text-sm fine:min-h-9 fine:py-1.5',
        sm: 'min-h-11 px-3 py-1.5 text-sm fine:min-h-8 fine:py-1',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
