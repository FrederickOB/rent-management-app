import { ButtonLink, Arrow } from '../components/button';
import { Hero3D } from '../components/hero-3d';
import { Illustration } from '../components/illustration';
import { ParticleWords } from '../components/particle-words';
import {
  PaidUntilCard,
  PaymentCard,
  RepairsCard,
  StatementCard,
} from '../components/product-cards';
import { SiteFooter } from '../components/site-footer';
import { SiteHeader } from '../components/site-header';
import { Steps } from '../components/steps';
import {
  closing,
  faq,
  features,
  hero,
  owners,
  pricing,
  problems,
  steps,
  tenants,
  trust,
} from '../content/home';

/*
 * The home page (M17 plan 3.2). One bright thing per screen: the live 3D street in the hero.
 * Around it the page stays quiet: flat surfaces, one gold action, line icons, no tilt. The
 * illustrations below the hero are smaller, on plain panels, and each shows its own idea.
 */

function SectionTitle({
  eyebrow,
  title,
  lead,
  tone = 'light',
}: {
  readonly eyebrow?: string;
  readonly title: string;
  readonly lead?: string;
  readonly tone?: 'light' | 'hero';
}) {
  return (
    <div className="reveal max-w-3xl">
      {eyebrow && (
        <p
          className={`text-sm font-medium ${tone === 'hero' ? 'text-hero-muted-foreground' : 'text-primary'}`}
        >
          {eyebrow}
        </p>
      )}
      <h2
        className={`font-display text-balance mt-3 text-[1.625rem] leading-[1.15] tracking-[-0.01em] md:text-[2.25rem] ${tone === 'hero' ? 'text-white' : 'text-foreground'}`}
        style={{ fontWeight: 500 }}
      >
        {title}
      </h2>
      {lead && (
        <p
          className={`text-pretty mt-4 max-w-2xl text-lg leading-relaxed ${tone === 'hero' ? 'text-hero-muted-foreground' : 'text-muted-foreground'}`}
        >
          {lead}
        </p>
      )}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" className="mt-1 size-[18px] shrink-0 text-primary" aria-hidden="true">
      <path
        d="m5 10.5 3 3 7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The plain panel an illustration sits on below the hero. */
const PANEL = 'bg-muted';

export default function HomePage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <SiteHeader overHero />
      <main id="main">
        {/* ----- Hero ----- */}
        <section className="surface-hero on-hero relative overflow-hidden pt-24 md:pt-28">
          <div className="relative mx-auto grid max-w-7xl items-center gap-8 px-5 pb-16 md:px-8 lg:grid-cols-[1fr_1.15fr] lg:gap-4 lg:pb-20">
            <div className="max-w-xl">
              <p
                className="arrive text-sm text-hero-muted-foreground"
                style={{ '--i': 0 } as React.CSSProperties}
              >
                {hero.eyebrow} · <span className="text-white">Pilot open</span>
              </p>
              <h1
                className="font-display arrive text-balance mt-5 text-[2.125rem] leading-[1.08] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.5rem]"
                style={{ fontWeight: 500, '--i': 1 } as React.CSSProperties}
              >
                <ParticleWords text={hero.title} />
              </h1>
              <p
                className="arrive text-pretty mt-6 max-w-lg text-lg leading-relaxed text-hero-muted-foreground md:text-xl md:leading-relaxed"
                style={{ '--i': 2 } as React.CSSProperties}
              >
                {hero.lead}
              </p>
              <div
                className="arrive mt-8 flex flex-col gap-3 sm:flex-row"
                style={{ '--i': 3 } as React.CSSProperties}
              >
                <ButtonLink href="/pilot/" variant="gold">
                  Join the pilot <Arrow />
                </ButtonLink>
                <ButtonLink href="#how-it-works" variant="ghost-hero">
                  See how it works
                </ButtonLink>
              </div>
            </div>

            <div className="relative">
              <Hero3D sizes="(min-width: 1024px) 640px, 100vw" />
              <PaymentCard className="absolute bottom-[4%] left-0 hidden md:block" />
            </div>
          </div>
          <div className="relative border-t border-white/10">
            <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-5 text-sm text-hero-muted-foreground md:flex-row md:justify-between md:px-8">
              <p>{hero.rails}</p>
              <p className="text-white">{hero.trust}</p>
            </div>
          </div>
        </section>

        {/* ----- The problem ----- */}
        <section className="mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <SectionTitle eyebrow={problems.eyebrow} title={problems.title} />
          <div className="reveal mt-12 grid gap-x-6 gap-y-12 md:grid-cols-3">
            {problems.items.map((item) => (
              <article key={item.title}>
                <div className={`overflow-hidden rounded-[var(--radius-card)] ${PANEL}`}>
                  <Illustration name={item.scene} sizes="(min-width: 768px) 33vw, 100vw" />
                </div>
                <h3 className="font-display mt-5 text-lg" style={{ fontWeight: 500 }}>
                  {item.title}
                </h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ----- How it works ----- */}
        <section id="how-it-works" className="scroll-mt-20 border-y border-border bg-card">
          <div className="mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-32">
            <SectionTitle eyebrow={steps.eyebrow} title={steps.title} />
            <div className="mt-12">
              <Steps
                steps={steps.items.map((s) => ({
                  title: s.title,
                  body: <p>{s.body}</p>,
                  picture: <Illustration name={s.scene} sizes="(min-width: 1024px) 560px, 100vw" />,
                }))}
              />
            </div>
          </div>
        </section>

        {/* ----- Features ----- */}
        <section
          id="features"
          className="mx-auto max-w-7xl scroll-mt-20 px-5 py-24 md:px-8 md:py-32"
        >
          <SectionTitle eyebrow={features.eyebrow} title={features.title} />
          <div className="reveal mt-12 grid gap-6 lg:grid-cols-6">
            <article className="grid overflow-hidden rounded-[var(--radius-sheet)] border border-border bg-card md:grid-cols-2 lg:col-span-4">
              <div className="flex flex-col justify-between gap-8 p-6 md:p-8">
                <div>
                  <h3 className="font-display text-xl md:text-2xl" style={{ fontWeight: 500 }}>
                    {features.paidUntil.title}
                  </h3>
                  <p className="mt-3 leading-relaxed text-muted-foreground">
                    {features.paidUntil.body}
                  </p>
                </div>
                <PaidUntilCard className="w-full max-w-64" />
              </div>
              <div className={`flex items-center ${PANEL}`}>
                <Illustration name="paid-until" sizes="(min-width: 1024px) 420px, 100vw" />
              </div>
            </article>
            <FeatureCard
              className="lg:col-span-2"
              title={features.cash.title}
              body={features.cash.body}
              scene="cash-control"
            />
            <FeatureCard
              className="lg:col-span-2"
              title={features.notices.title}
              body={features.notices.body}
              scene="notice"
            />
            <FeatureCard
              className="lg:col-span-2"
              title={features.inbox.title}
              body={features.inbox.body}
              scene="inbox"
            />
            <article className="flex flex-col gap-6 rounded-[var(--radius-sheet)] border border-border bg-card p-6 lg:col-span-2">
              <div>
                <h3 className="font-display text-lg" style={{ fontWeight: 500 }}>
                  {features.statements.title}
                </h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  {features.statements.body}
                </p>
              </div>
              <div className="mt-auto">
                <StatementCard />
              </div>
            </article>
            <article className="grid items-center gap-6 rounded-[var(--radius-sheet)] border border-border bg-card p-6 md:grid-cols-2 md:p-8 lg:col-span-6">
              <div>
                <h3 className="font-display text-xl" style={{ fontWeight: 500 }}>
                  {features.repairs.title}
                </h3>
                <p className="mt-2 max-w-md leading-relaxed text-muted-foreground">
                  {features.repairs.body}
                </p>
              </div>
              <RepairsCard />
            </article>
          </div>
        </section>

        {/* ----- Trust ----- */}
        <section id="trust" className="surface-hero on-hero scroll-mt-20">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-24 md:px-8 md:py-32 lg:grid-cols-[1.3fr_1fr] lg:gap-16">
            <div>
              <SectionTitle
                eyebrow={trust.eyebrow}
                title={trust.title}
                lead={trust.lead}
                tone="hero"
              />
              <dl className="reveal mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2">
                {trust.points.map((p) => (
                  <div key={p.title} className="border-t border-white/15 pt-4">
                    <dt className="font-medium text-white">{p.title}</dt>
                    <dd className="mt-2 text-sm leading-relaxed text-hero-muted-foreground">
                      {p.body}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-8 text-sm text-hero-muted-foreground">{trust.footnote}</p>
            </div>
            <div className="reveal mx-auto w-full max-w-md overflow-hidden rounded-[var(--radius-sheet)] bg-primary-soft">
              <Illustration name="vault" sizes="(min-width: 1024px) 448px, 100vw" />
            </div>
          </div>
        </section>

        {/* ----- Owners ----- */}
        <section className="mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <SectionTitle eyebrow={owners.eyebrow} title={owners.title} />
          <dl className="reveal mt-12 divide-y divide-border border-y border-border">
            {owners.items.map((o) => (
              <div
                key={o.title}
                className="grid gap-2 py-6 md:grid-cols-[1fr_2fr] md:gap-8 md:py-8"
              >
                <dt className="font-display text-lg md:text-xl" style={{ fontWeight: 500 }}>
                  {o.title}
                  {'later' in o && o.later && (
                    <span className="ml-3 align-middle font-sans text-sm font-normal text-muted-foreground">
                      Coming later
                    </span>
                  )}
                </dt>
                <dd className="max-w-2xl text-lg leading-relaxed text-muted-foreground">
                  {o.body}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ----- Tenants ----- */}
        <section className="border-y border-border bg-card">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-24 md:px-8 md:py-32 lg:grid-cols-2 lg:gap-16">
            <div
              className={`order-2 overflow-hidden rounded-[var(--radius-sheet)] lg:order-1 ${PANEL}`}
            >
              <Illustration name="tenant" sizes="(min-width: 1024px) 560px, 100vw" />
            </div>
            <div className="order-1 lg:order-2">
              <SectionTitle eyebrow={tenants.eyebrow} title={tenants.title} lead={tenants.lead} />
              <ul className="reveal mt-8 space-y-3">
                {tenants.points.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-lg">
                    <CheckIcon />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ----- Pricing ----- */}
        <section
          id="pricing"
          className="mx-auto max-w-7xl scroll-mt-20 px-5 py-24 md:px-8 md:py-32"
        >
          <SectionTitle eyebrow={pricing.eyebrow} title={pricing.title} lead={pricing.lead} />
          <div className="reveal mt-12 grid divide-y divide-border rounded-[var(--radius-sheet)] border border-border bg-card md:grid-cols-3 md:divide-x md:divide-y-0">
            {pricing.tiers.map((t) => (
              <article key={t.name} className="p-6 md:p-8">
                <h3 className="font-display text-xl" style={{ fontWeight: 500 }}>
                  {t.name}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{t.for}</p>
                <ul className="mt-6 space-y-3">
                  {t.items.map((item) => (
                    <li key={item} className="flex gap-3 text-[0.95rem]">
                      <CheckIcon />
                      {item}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <p className="mt-6 text-muted-foreground">{pricing.note}</p>
        </section>

        {/* ----- FAQ ----- */}
        <section id="faq" className="scroll-mt-20 border-t border-border bg-card">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 md:px-8 md:py-32 lg:grid-cols-[1fr_1.6fr]">
            <SectionTitle eyebrow={faq.eyebrow} title={faq.title} />
            <div className="divide-y divide-border border-y border-border">
              {faq.items.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-[1.05rem] font-medium [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <svg
                      viewBox="0 0 20 20"
                      className="size-[18px] shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                      aria-hidden="true"
                    >
                      <path
                        d="M10 4v12M4 10h12"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </summary>
                  <p className="max-w-2xl pb-6 leading-relaxed text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ----- Closing ----- */}
        <section className="border-t border-border">
          <div className="reveal mx-auto max-w-3xl px-5 py-24 text-center md:px-8 md:py-32">
            <h2
              className="font-display text-balance text-3xl leading-[1.12] tracking-[-0.01em] md:text-[2.5rem]"
              style={{ fontWeight: 500 }}
            >
              {closing.title}
            </h2>
            <p className="text-pretty mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
              {closing.lead}
            </p>
            <div className="mt-8 flex justify-center">
              <ButtonLink href="/pilot/" variant="primary">
                Join the pilot <Arrow />
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function FeatureCard({
  title,
  body,
  scene,
  className = '',
}: {
  readonly title: string;
  readonly body: string;
  readonly scene: 'cash-control' | 'notice' | 'inbox';
  readonly className?: string;
}) {
  return (
    <article
      className={`flex flex-col overflow-hidden rounded-[var(--radius-sheet)] border border-border bg-card ${className}`}
    >
      <div className={PANEL}>
        <Illustration name={scene} sizes="(min-width: 1024px) 400px, 100vw" />
      </div>
      <div className="p-6">
        <h3 className="font-display text-lg" style={{ fontWeight: 500 }}>
          {title}
        </h3>
        <p className="mt-2 leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </article>
  );
}
