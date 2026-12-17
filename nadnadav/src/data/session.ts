import type { MemberId } from '../../shared/types';

/** Who this phone is, and where the household lives. Kept in localStorage. */

export interface Session {
  server: string; // https://nadnadav.xxx.workers.dev
  hid: string; // household id (random, secret-ish)
  token: string; // this device's secret (the server only stores its hash)
  me: MemberId;
  invite?: string; // invite secret (shown to add the partner's phone)
  creator?: boolean; // this phone created the household (registers it on first sync)
  registered?: boolean;
}

const KEY = 'nadnadav.session';

export const DEFAULT_SERVER = (import.meta.env.VITE_NADNADAV_SERVER ?? '').replace(/\/$/, '');

let cached: Session | null | undefined;
const subs = new Set<() => void>();

export function getSession(): Session | null {
  if (cached === undefined) {
    try { cached = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { cached = null; }
  }
  return cached ?? null;
}

export function setSession(s: Session | null) {
  cached = s;
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  subs.forEach(f => f());
}

export function patchSession(p: Partial<Session>) {
  const s = getSession();
  if (s) setSession({ ...s, ...p });
}

export function onSession(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }

export function randomToken(bytes = 24): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** The link the partner opens to join (contains the household id, invite secret, server and names). */
export function inviteLink(s: Session, members: { id: string; name: string }[]): string {
  const base = location.href.split('#')[0];
  const n = members.map(m => `${m.id}:${m.name}`).join(',');
  return `${base}#/join?h=${encodeURIComponent(s.hid)}&i=${encodeURIComponent(s.invite ?? '')}&s=${encodeURIComponent(s.server)}&n=${encodeURIComponent(n)}`;
}
