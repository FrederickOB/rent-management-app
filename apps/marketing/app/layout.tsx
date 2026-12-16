import { Fragment_Mono, Reddit_Sans, Unbounded } from 'next/font/google';
import {
  cssColourVariables,
  cssDeclarations,
  cssRadiusVariables,
  cssShadowVariables,
  motion,
} from '@rent/tokens';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { LiveScenes } from '../components/live-scenes';
import { site } from '../site.config';
import './globals.css';

/*
 * Fonts are downloaded at build time and served from this site (M17 decision 5): no request to
 * Google from a visitor's browser.
 */
/*
 * Unbounded for headlines, Reddit Sans for text, Fragment Mono for unit codes and references.
 * Each one draws the cedi sign (GH₵) itself, so a figure never mixes in a fallback font.
 */
const text = Reddit_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-text' });
const heading = Unbounded({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-heading',
  weight: ['500'],
});
const mono = Fragment_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-code',
  weight: '400',
});

const curve = (points: readonly number[]) => points.join(', ');

/**
 * The tokens as custom properties, written from packages/tokens itself (ADR-017): the site
 * cannot hold a colour, corner or duration the product does not.
 */
const tokens = `:root {
${cssDeclarations(cssColourVariables('light'))}
${cssDeclarations(cssRadiusVariables())}
${cssDeclarations(cssShadowVariables())}
  --duration-fast: ${motion.duration.fast}ms;
  --duration-base: ${motion.duration.base}ms;
  --duration-slow: ${motion.duration.slow}ms;
  --stagger: ${motion.stagger}ms;
  --curve-settle: ${curve(motion.curve.settle)};
  --curve-overshoot: ${curve(motion.curve.overshoot)};
  --ease-settle: cubic-bezier(${curve(motion.curve.settle)});
  --ease-overshoot: cubic-bezier(${curve(motion.curve.overshoot)});
  color-scheme: light;
}`;

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name}: collect rent, control cash, prove every notice`,
    template: `%s · ${site.name}`,
  },
  description:
    'Rent collection for Ghanaian landlords and agencies: MoMo, bank and card payments that settle straight to your account, caretakers’ cash under control, advance rent tracked month by month, and notices tenants open and sign.',
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: 'en_GH',
    images: ['/illustrations/hero-1920.webp'],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#0B3B33',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en-GH" className={`${text.variable} ${heading.variable} ${mono.variable}`}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: tokens }} />
      </head>
      <body className="min-h-dvh">
        {children}
        <LiveScenes />
      </body>
    </html>
  );
}
