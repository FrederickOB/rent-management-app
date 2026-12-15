/**
 * Everything about the site that the founder may change without touching a page (M17 plan 5.1).
 *
 * The product has no name yet (M17 decision 2): `name` is the placeholder until one is chosen,
 * and nothing else on the site, images included, spells it out.
 */
export const site = {
  name: 'Rent Platform',
  /**
   * The site's signature line, from the PRD's vision (M17 plan 3.3). Only its first sentence: the
   * vision's "every notice acknowledged" would read as a promise, and an unsigned notice is served
   * by hand instead (CLAUDE.md section 9).
   */
  tagline: 'Every cedi traced from tenant to owner',
  /**
   * The pilot's WhatsApp number, in international form without the plus (M17 decision 7).
   * PLACEHOLDER: `233000000000` cannot be a Ghanaian line (no number starts 0 after +233). The
   * e2e test knows it, so the site cannot launch with it by accident unnoticed.
   */
  whatsappNumber: '233000000000',
  /** PLACEHOLDER on a reserved domain (RFC 2606) until the founder gives the address. */
  email: 'pilot@example.com',
  /**
   * While live rent collection waits for counsel's licensing opinion (OQ-03), every action says
   * "Join the pilot". Off, the wording becomes a waitlist.
   */
  pilotOpen: true,
  /** The public address the site will live at, for canonical links and the sitemap. */
  url: 'https://example.com',
} as const;

export const PLACEHOLDER_WHATSAPP = '233000000000';
export const PLACEHOLDER_EMAIL = 'pilot@example.com';
