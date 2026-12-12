import { describe, expect, it } from 'vitest';
import { visibleItems, activeItemKey, matchNav } from './navModel';
import { RoleName, type UserWithRoles } from '@/types';

function user(roles: RoleName[]): UserWithRoles {
  return { id: 'u', username: 'u', full_name: 'U', active: true, roles } as UserWithRoles;
}
const keys = (u: UserWithRoles) => new Set(visibleItems(u).map((i) => i.key));

describe('global nav model — permission filtering', () => {
  it('ADMIN sees the admin group; performer/approver do not', () => {
    expect(keys(user([RoleName.ADMIN])).has('admin-users')).toBe(true);
    expect(keys(user([RoleName.PERFORMER])).has('admin-users')).toBe(false);
    expect(keys(user([RoleName.APPROVER])).has('admin-users')).toBe(false);
  });

  it('role-specific entries show only for the right role', () => {
    // "בד״ח חדש" = performers/admins; "ממתינים לאישור" = approvers/admins;
    // "אישור הסמכות" = certifiers.
    const perf = keys(user([RoleName.PERFORMER]));
    expect(perf.has('new')).toBe(true);
    expect(perf.has('pending')).toBe(false);
    expect(perf.has('certify')).toBe(false);

    const appr = keys(user([RoleName.APPROVER]));
    expect(appr.has('pending')).toBe(true);
    expect(appr.has('new')).toBe(false);

    expect(keys(user([RoleName.CERTIFIER])).has('certify')).toBe(true);
  });

  it('shared areas are visible to any authenticated user', () => {
    const perf = keys(user([RoleName.PERFORMER]));
    for (const k of ['home', 'history', 'tracking', 'certificates']) expect(perf.has(k)).toBe(true);
  });

  it('menu search tolerates Hebrew inflections (prefix match)', () => {
    // "תעודה" should find certificate items whose labels say "תעודות".
    expect(matchNav('עיצוב תעודות', 'תעודה')).toBe(true);
    expect(matchNav('תעודות הסמכה', 'תעודה')).toBe(true);
    // gershayim-insensitive: "בדח" finds "בד״חים".
    expect(matchNav('היסטוריית בד״חים', 'בדח')).toBe(true);
    // a plain substring still matches
    expect(matchNav('ניהול משתמשים', 'משתמש')).toBe(true);
    // unrelated query does not match
    expect(matchNav('תקלות במעקב', 'תעודה')).toBe(false);
  });

  it('activeItemKey matches the longest route (nested wins)', () => {
    expect(activeItemKey('/')).toBe('home');
    expect(activeItemKey('/admin')).toBe('admin');
    expect(activeItemKey('/admin/subsystems')).toBe('admin-subsystems');
    expect(activeItemKey('/admin/subsystems/abc123')).toBe('admin-subsystems'); // detail → section
    expect(activeItemKey('/history')).toBe('history');
  });
});
