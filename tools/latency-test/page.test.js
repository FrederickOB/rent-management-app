import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const stats = readFileSync(new URL('./stats.js', import.meta.url), 'utf8');

/** The code between the markers, with formatting and `export` taken out. */
function code(text) {
  const start = text.indexOf('// stats:begin');
  const end = text.indexOf('// stats:end');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text
    .slice(start, end)
    .replace(/^\s*export /gm, '')
    .replace(/\s+/g, '')
    .replace(/,([)\]}])/g, '$1');
}

describe('M12 decision 5 the latency test page', () => {
  it('is one file under 50 kB with no external script, style, font or image', () => {
    expect(Buffer.byteLength(page)).toBeLessThan(50 * 1024);
    expect(page).not.toMatch(/<script[^>]+src=/i);
    expect(page).not.toMatch(/<link[^>]+rel=["']?stylesheet/i);
    expect(page).not.toMatch(/<img\b/i);
    // CSS imports and url() references to anything outside the page.
    expect(page).not.toMatch(/@import|url\(\s*['"]?(https?:|\/\/)/);
    expect(page).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    );
  });

  it('its script parses (no clash between the statistics and the page code)', () => {
    const script = page.slice(
      page.indexOf('<script>') + '<script>'.length,
      page.indexOf('</script>'),
    );
    expect(() => new Function(script)).not.toThrow();
  });

  it('carries exactly the tested statistics module', () => {
    expect(code(page)).toBe(code(stats));
  });

  it('times the three regions through public endpoints that need no account', () => {
    expect(page).toContain("'https://dynamodb.' + region + '.amazonaws.com/ping'");
    expect(page).toContain("'.s3.' + region + '.amazonaws.com/'");
    expect(page).toContain("credentials: 'omit'");
    expect(page).toContain('https://wa.me/?text=');
  });
});
