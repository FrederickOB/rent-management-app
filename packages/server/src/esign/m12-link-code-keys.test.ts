import { describe, expect, it } from 'vitest';
import { loadConfig } from '../core/config';
import { SigningHasher } from './secrets';

const s = (tag: string) => `${tag}-${'0123456789abcdef'.repeat(3)}`;

describe('M12 decision 7 rotation: link codes accept the previous LINK_CODE_SECRET, and write the current', () => {
  it('a link code stored with the previous link code secret still matches; limit keys use the current one', () => {
    const before = new SigningHasher(s('old'));
    const during = new SigningHasher(s('new'), s('old'));
    const stored = before.code('challenge-1', '123456');
    expect(during.codeMatches('challenge-1', '123456', stored)).toBe(true);
    expect(during.codeMatches('challenge-2', '123456', stored)).toBe(false);
    expect(new SigningHasher(s('new')).codeMatches('challenge-1', '123456', stored)).toBe(false);
    expect(during.address('1.2.3.4')).toBe(new SigningHasher(s('new')).address('1.2.3.4'));
    const config = loadConfig({
      DATABASE_URL: 'postgres://rent_app@localhost:5432/rent',
      API_BASE_URL: 'https://api.example.invalid',
      WEB_ORIGIN: 'https://app.example.invalid',
      LINKS_ORIGIN: 'https://links.example.invalid',
      TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
      BETTER_AUTH_SECRET: s('better-auth'),
      LINK_CODE_SECRET: s('new'),
      LINK_CODE_SECRET_PREVIOUS: s('old'),
    });
    expect(SigningHasher.forConfig(config).codeMatches('challenge-1', '123456', stored)).toBe(true);
  });
});
