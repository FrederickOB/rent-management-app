/**
 * The tint behind a person's initials (ADR-018; M14 plan 4.3). Decoration only: the name is always
 * written beside it. The same name always gets the same tint, so a tenant looks the same on every
 * page; nothing about the person decides it but the letters of their name.
 */
export const AVATAR_TINTS = ['mint', 'sand', 'sky', 'rose'] as const;
export type AvatarTint = (typeof AVATAR_TINTS)[number];

export function avatarTint(name: string): AvatarTint {
  let sum = 0;
  for (const letter of name.trim().toLowerCase()) sum = (sum * 31 + letter.codePointAt(0)!) % 9973;
  return AVATAR_TINTS[sum % AVATAR_TINTS.length]!;
}
