import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// M16 plan section 6, part b. The set-up guide holds no form and no rule of its own: it shows what
// the records say and sends people to the page that does each job. These tests read the guide's
// own source to hold that: what it writes, what it may never call, and that the way back from a
// longer job is a fixed address. How it behaves is checked in the browser (e2e/m16-setup.spec.ts).

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

const GUIDE = [
  'app/(app)/setup/page.tsx',
  'app/(app)/setup/setup-controls.tsx',
  'app/(app)/setup-panel.tsx',
  'components/setup-return.tsx',
  'lib/server/setup.ts',
  'lib/setup.ts',
] as const;
const guide = GUIDE.map((path) => ({ path, text: read(path) }));

describe('M16 set-up fills in nothing with legal weight', () => {
  it('the guide’s only write is adding an owner, through the Owners page’s own call', () => {
    const writes = guide.flatMap(({ path, text }) =>
      [...text.matchAll(/\bapi\(\)\.(\w+)\.(\w+)\(/g)].map((m) => `${path}: ${m[1]}.${m[2]}`),
    );
    expect(writes).toEqual(['app/(app)/setup/setup-controls.tsx: owners.create']);
  });

  it('it never approves, confirms, rejects or acknowledges anything, and never touches notices', () => {
    for (const { path, text } of guide) {
      // Calls, not words: the guide's sentences do say "approve" and "confirm".
      expect(text, path).not.toMatch(
        /\.(decide|approve|confirm|selfConfirm|reject|acknowledge)\w*\(/,
      );
      expect(text, path).not.toMatch(/\bapi\b[^\n]*\.notices?\b/);
      expect(text, path).not.toMatch(/noticeSettings|noticesToQuit|acknowledgement\w*\(/);
    }
  });

  it('the server side of the guide only reads', () => {
    const server = read('lib/server/setup.ts');
    const calls = [...server.matchAll(/\b(load[A-Z]\w*)\(/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    const session = read('lib/server/session.ts');
    for (const name of new Set(calls)) {
      if (name === 'loadSetupPanel' || name === 'loadSetupGuide') continue;
      const body = new RegExp(
        `export (?:async )?function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`,
      ).exec(session)?.[1];
      expect(body, `${name} is in lib/server/session.ts`).toBeDefined();
      expect(body, name).toMatch(/\.(list|get|agreements|me|options)\w*\(/);
      expect(body, name).not.toMatch(/\.(create|update|delete|remove|decide|record|post)\w*\(/);
    }
  });

  it('skip, hide and "these are right" are kept in a cookie and sent nowhere', () => {
    const controls = read('app/(app)/setup/setup-controls.tsx');
    expect(controls).toMatch(/document\.cookie = setupCookie\(/);
    expect(controls).not.toMatch(/localStorage|sessionStorage|fetch\(/);
  });
});

describe('M16 set-up leaves and resumes', () => {
  it('the way back from a longer job is the guide’s fixed address, never one read from the URL', () => {
    const bar = read('components/setup-return.tsx');
    expect(bar).toMatch(/href="\/setup"/);
    expect(bar).not.toMatch(/searchParams|useSearchParams|href=\{/);
    // Each page only asks "was this opened from set-up?", which is a yes or a no.
    for (const path of [
      'app/(app)/tenants/new/page.tsx',
      'app/(app)/leases/new/page.tsx',
      'app/(app)/leases/paper/page.tsx',
      'app/(app)/leases/[leaseId]/page.tsx',
      'app/(app)/settings/settlement/page.tsx',
    ]) {
      const text = read(path);
      expect(text, path).toMatch(/fromSetup\(query\.from\)/);
      expect(text, path).toMatch(/<SetupReturn \/>/);
      expect(text, path).not.toMatch(/redirect\(\s*query\.|href=\{\s*query\./);
    }
  });

  it('a form opened from the guide goes on to a fixed place when it saves', () => {
    const fixed: Record<string, RegExp> = {
      'app/(app)/portfolio/new/property-wizard.tsx':
        /router\.push\(`\$\{setupStepHref\('property'\)\}&added=1`\)/,
      'app/(app)/tenants/new/new-tenant-form.tsx': /router\.push\(setupStepHref\('leases'\)\)/,
      'app/(app)/leases/lease-builder.tsx': /fromSetup \? setupLink\(page\) : page/,
      'app/(app)/leases/paper/paper-lease-form.tsx': /fromSetup \? setupLink\(page\) : page/,
    };
    for (const [path, pattern] of Object.entries(fixed)) expect(read(path), path).toMatch(pattern);
  });
});
