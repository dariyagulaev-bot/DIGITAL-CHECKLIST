import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '@/test/helpers';
import { db } from '@/data/db';
import { login } from './auth';
import { RoleName } from '@/types';

describe('login self-heal on an unseeded database', () => {
  beforeEach(async () => {
    await resetDb(); // completely empty: no roles, no users (seed never ran)
  });

  it('seeds the default admin on first login attempt and authenticates', async () => {
    expect(await db.users.count()).toBe(0);
    const u = await login('admin', 'admin123');
    expect(u).not.toBeNull();
    expect(u!.roles).toContain(RoleName.ADMIN);
    // The store is now populated (idempotent seed ran once).
    expect(await db.users.count()).toBeGreaterThan(0);
  });

  it('still rejects a wrong password after self-heal', async () => {
    expect(await login('admin', 'wrong-password')).toBeNull();
  });
});
