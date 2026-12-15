import type { Metadata } from 'next';
import { SiteFooter } from '../../components/site-footer';
import { SiteHeader } from '../../components/site-header';
import { site } from '../../site.config';

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'What this website does with your information: it sets no cookies, runs no tracking and keeps nothing you type.',
};

/**
 * Facts about the website only (M17 decision 8). The product's own privacy notice is for counsel
 * (docs/privacy-notice-outline.md, OQ-53) and is not written here.
 */
export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-5 pt-28 pb-24 md:px-8 md:pt-36">
        <h1
          className="font-display text-4xl tracking-tight md:text-5xl"
          style={{ fontWeight: 600 }}
        >
          Privacy on this website
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          This page is about this website only. The privacy notice for the product itself is being
          prepared with our lawyers.
        </p>
        <div className="mt-10 space-y-8 text-[1.05rem] leading-relaxed">
          <section>
            <h2 className="font-display text-2xl" style={{ fontWeight: 600 }}>
              No cookies, no tracking
            </h2>
            <p className="mt-2">
              This site sets no cookies and runs no analytics or advertising scripts. Its pages,
              fonts and pictures are all served from this site; your browser is not sent to anyone
              else while you read it.
            </p>
          </section>
          <section>
            <h2 className="font-display text-2xl" style={{ fontWeight: 600 }}>
              Nothing you type is kept here
            </h2>
            <p className="mt-2">
              There are no forms on this site. If you contact us, you do it on WhatsApp or by email,
              and your message reaches us there, under WhatsApp’s or your email provider’s own
              terms.
            </p>
          </section>
          <section>
            <h2 className="font-display text-2xl" style={{ fontWeight: 600 }}>
              Questions
            </h2>
            <p className="mt-2">
              Write to{' '}
              <a
                className="font-medium text-primary underline underline-offset-4"
                href={`mailto:${site.email}`}
              >
                {site.email}
              </a>
              .
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
