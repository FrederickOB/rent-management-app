import { describe, expect, it } from 'vitest';
import { AVATAR_TINTS, avatarTint } from './avatar';

const NAMES = [
  'Ama Owusu',
  'Kofi Mensah',
  'Abena Boateng',
  'Yaw Darko',
  'Esi Asante',
  'Kwame Addo',
  'Akua Sarpong',
  'Kojo Antwi',
  'Osu Ridge Traders Ltd',
  'É. N’Diaye',
  '',
];

describe('M14 avatar: the tint behind a person’s initials', () => {
  it.each(NAMES)('gives %j one of the four tints, the same each time', (name) => {
    expect(AVATAR_TINTS).toContain(avatarTint(name));
    expect(avatarTint(name)).toBe(avatarTint(name));
  });

  it('ignores case and the space around a name', () => {
    for (const name of NAMES) expect(avatarTint(`  ${name.toUpperCase()} `)).toBe(avatarTint(name));
  });

  it('uses every tint across a list of names, so a table is not one colour', () => {
    expect(new Set(NAMES.map(avatarTint)).size).toBe(AVATAR_TINTS.length);
  });
});
