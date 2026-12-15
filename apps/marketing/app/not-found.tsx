import { ButtonLink } from '../components/button';
import { Illustration } from '../components/illustration';
import { SiteHeader } from '../components/site-header';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto grid min-h-dvh max-w-5xl items-center gap-8 px-5 pt-24 pb-16 md:grid-cols-2 md:px-8"
      >
        <div>
          <p className="font-mono text-sm text-primary">404</p>
          <h1
            className="font-display mt-3 text-3xl tracking-tight md:text-4xl"
            style={{ fontWeight: 500 }}
          >
            This unit isn’t on the register.
          </h1>
          <p className="mt-4 text-lg text-muted-foreground">
            The page you were looking for doesn’t exist, or has moved.
          </p>
          <ButtonLink href="/" className="mt-8">
            Back to the home page
          </ButtonLink>
        </div>
        <Illustration name="problem-notice" sizes="(min-width: 768px) 480px, 100vw" />
      </main>
    </>
  );
}
