import type { Tint } from './theme';

/**
 * The letters on a person's or a landlord's disc: the first letter of the first and last words of
 * the name ("Abena Mensah" is AM; "Osu Ridge Property Managers" is OM), or of the one word. Only
 * words that begin with a letter or a digit count, so "Ama Tenant (demo)" is AT.
 */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const chosen = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return chosen
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

const ORDER: readonly Tint[] = ['mint', 'sand', 'sky', 'rose'];

/**
 * The tint of a landlord's disc, from its id, so the same landlord has the same colour every
 * time. It tells landlords apart at a glance and means nothing more than that.
 */
export function tintFor(seed: string): Tint {
  let sum = 0;
  for (const letter of seed) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return ORDER[sum % ORDER.length]!;
}
