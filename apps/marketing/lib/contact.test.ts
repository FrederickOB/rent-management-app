import { describe, expect, it } from 'vitest';
import { emailLink, PILOT_MESSAGE, whatsappLink } from './contact';

describe('M17 pilot contact: joining goes straight to a person, and the site stores nothing', () => {
  it('builds a wa.me link with the message encoded', () => {
    const link = new URL(whatsappLink('233241234567'));
    expect(link.origin).toBe('https://wa.me');
    expect(link.pathname).toBe('/233241234567');
    expect(link.searchParams.get('text')).toBe(PILOT_MESSAGE);
  });

  it('refuses a number with a plus, spaces or letters', () => {
    expect(() => whatsappLink('+233 24 123 4567')).toThrow();
    expect(() => whatsappLink('call-me')).toThrow();
  });

  it('builds a mailto link with a subject and the same message', () => {
    const link = emailLink('pilot@example.com');
    expect(link.startsWith('mailto:pilot@example.com?')).toBe(true);
    expect(decodeURIComponent(link)).toContain('Joining the pilot');
    expect(decodeURIComponent(link)).toContain(PILOT_MESSAGE);
  });
});
