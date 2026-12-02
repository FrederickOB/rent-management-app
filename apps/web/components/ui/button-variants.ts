import { cva } from 'class-variance-authority';

/**
 * shadcn's button (M13; ADR-017). Primary actions are ink, the same in every company; the company's
 * brand colour marks identity, not actions (M13 decision 3). A danger button reverses or removes
 * something and says so in its label.
 *
 * In a module of its own, without `'use client'`, so server components can style a link as a
 * button (link-styles.ts) as well as the client Button.
 */
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-control border font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        primary:
          'border-primary bg-primary text-primary-foreground not-disabled:hover:bg-primary/85',
        secondary: 'border-input bg-card text-foreground not-disabled:hover:bg-accent',
        danger:
          'border-destructive bg-destructive text-destructive-foreground not-disabled:hover:bg-destructive/90',
        ghost: 'border-transparent bg-transparent text-foreground not-disabled:hover:bg-accent',
      },
      size: {
        md: 'min-h-11 px-4 py-2 text-sm',
        sm: 'min-h-9 px-3 py-1.5 text-sm',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
