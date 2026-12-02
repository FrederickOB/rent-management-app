import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Rent Platform', template: '%s | Rent Platform' },
  description: 'Collect rent, control cash and keep owner ledgers.',
  robots: { index: false, follow: false },
};

/**
 * Inter, self-hosted by Next.js at build time: no request goes to Google from a browser (ADR-017,
 * M13 decision 9). Staff screens only; tenants' pages use the phone's own font.
 */
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en-GB" className={inter.variable}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
