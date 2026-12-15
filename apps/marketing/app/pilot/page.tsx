import type { Metadata } from 'next';
import { WhatsAppIcon } from '../../components/button';
import { Illustration } from '../../components/illustration';
import { SiteFooter } from '../../components/site-footer';
import { SiteHeader } from '../../components/site-header';
import { pilot } from '../../content/pilot';
import { emailLink, PILOT_MESSAGE, whatsappLink } from '../../lib/contact';
import { site } from '../../site.config';

export const metadata: Metadata = {
  title: 'Join the pilot',
  description: pilot.lead,
};

export default function PilotPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="pt-16 md:pt-[4.5rem]">
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 md:px-8 md:py-24 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="arrive text-sm font-medium text-primary">{pilot.eyebrow}</p>
            <h1
              className="font-display arrive text-balance mt-3 text-[2.125rem] leading-[1.08] tracking-[-0.03em] md:text-5xl"
              style={{ fontWeight: 500, '--i': 1 } as React.CSSProperties}
            >
              {pilot.title}
            </h1>
            <p
              className="arrive text-pretty mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground"
              style={{ '--i': 2 } as React.CSSProperties}
            >
              {pilot.lead}
            </p>

            <div
              id="contact"
              className="arrive mt-8 rounded-[var(--radius-sheet)] border border-border bg-card p-6"
              style={{ '--i': 3 } as React.CSSProperties}
            >
              <p className="font-medium">Message us to join</p>
              <p className="mt-1 text-sm text-muted-foreground">
                We’ll fill in the start for you: “{PILOT_MESSAGE}”
              </p>
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <a
                  href={whatsappLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-contact="whatsapp"
                  className="press inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-[#1A8045] px-5 font-medium text-white hover:bg-[#15703B]"
                >
                  <WhatsAppIcon /> Message us on WhatsApp
                </a>
                <a
                  href={emailLink()}
                  data-contact="email"
                  className="press inline-flex min-h-12 items-center justify-center rounded-[var(--radius-control)] bg-card px-5 font-medium ring-1 ring-inset ring-foreground/15 hover:bg-muted"
                >
                  Email {site.email}
                </a>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">{pilot.privacy}</p>
            </div>
          </div>
          <div className="overflow-hidden rounded-[var(--radius-sheet)] bg-muted">
            <Illustration name="step-register" sizes="(min-width: 1024px) 560px, 100vw" priority />
          </div>
        </section>

        <section className="border-t border-border bg-card">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:px-8 lg:grid-cols-[1fr_1.5fr]">
            <div className="reveal">
              <h2 className="font-display text-2xl" style={{ fontWeight: 500 }}>
                {pilot.forWho.title}
              </h2>
              <ul className="mt-6 space-y-3">
                {pilot.forWho.items.map((item) => (
                  <li key={item} className="flex gap-3">
                    <svg
                      viewBox="0 0 20 20"
                      className="mt-1 size-[18px] shrink-0 text-primary"
                      aria-hidden="true"
                    >
                      <path
                        d="m5 10.5 3 3 7-7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="font-display reveal text-2xl" style={{ fontWeight: 500 }}>
                {pilot.next.title}
              </h2>
              <ol className="mt-6 grid gap-4 md:grid-cols-3">
                {pilot.next.items.map((step, i) => (
                  <li
                    key={step.title}
                    className="reveal rounded-[var(--radius-card)] border border-border bg-background p-5"
                  >
                    <span className="font-mono text-sm text-muted-foreground">Step {i + 1}</span>
                    <h3 className="mt-2 font-medium">{step.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
