/**
 * What each 3D illustration is, without drawing it (M17 plan 5.3): its still's size in CSS
 * pixels and the words that describe it. Pages read this; only the live hero loads three.js.
 * scripts/render-stills.mjs keeps the same sizes, and a unit test holds them together.
 */
export interface SceneMeta {
  readonly size: readonly [number, number];
  readonly alt: string;
}

export const scenes = {
  hero: {
    size: [960, 720],
    alt: 'A sand-coloured block of shops and flats in Osu. A tenant’s phone at the kerb pays rent; gold coins fly to lit windows, and a dashed gold path carries the money straight into the owner’s safe.',
  },
  'problem-cash': {
    size: [640, 480],
    alt: 'A bundle of cedi notes with three notes drifting away from it, beside a caretaker’s receipt book.',
  },
  'problem-advance': {
    size: [640, 480],
    alt: 'A tall stack of coins paid in advance, and a row of identical, unmarked month cards: no one can tell which month it has paid up to.',
  },
  'problem-notice': {
    size: [640, 480],
    alt: 'A closed green door with a sealed envelope left unopened on the step.',
  },
  'step-register': {
    size: [640, 480],
    alt: 'A spreadsheet of units beside a compound house and a block of flats whose top floor is being lowered into place.',
  },
  'step-pay': {
    size: [640, 480],
    alt: 'A phone showing the pay screen, with coins arcing from it to a small building.',
  },
  'step-receipt': {
    size: [640, 480],
    alt: 'A phone with a chat and a receipt card, a paper receipt floating beside it with a green tick.',
  },
  'paid-until': {
    size: [640, 480],
    alt: 'A stack of coins beside six month cards: two already used and laid flat, the current month standing with a gold top, three more standing ready.',
  },
  'cash-control': {
    size: [640, 480],
    alt: 'A padlock that opens only with two keys, one green and one gold, beside a bundle of notes and a receipt book.',
  },
  notice: {
    size: [640, 480],
    alt: 'A notice standing on its edge with a gold seal and a fingerprint mark, and a phone lying beside it showing a green tick.',
  },
  inbox: {
    size: [640, 480],
    alt: 'A phone with a conversation, surrounded by a WhatsApp-green bubble, a text-message bubble and an envelope: every channel on one record.',
  },
  tenant: {
    size: [640, 480],
    alt: 'The tenant app on a phone, showing the rent card with its paid-until bar, beside a paper receipt and a green tick.',
  },
  vault: {
    size: [640, 480],
    alt: 'Two gold coins rolling along a dashed gold path straight to the owner’s own green safe.',
  },
} as const satisfies Record<string, SceneMeta>;

export type SceneName = keyof typeof scenes;

export const SCENE_NAMES = Object.keys(scenes) as SceneName[];
