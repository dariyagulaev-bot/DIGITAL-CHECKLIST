import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { localNow } from '../../shared/dates';
import type { Day, Household, Member, MemberId } from '../../shared/types';
import { getSession, onSession, type Session } from './session';
import { onSync, syncState } from './sync';

export interface HomeCtx {
  session: Session;
  household: Household;
  members: Member[];
  me: Member;
  partner?: Member;
  byId: (id?: MemberId | 'both' | 'rotate') => Member | undefined;
  today: Day;
  now: number;
  tz: string;
  weekStart: number;
}

export const HomeContext = createContext<HomeCtx | null>(null);

export function useHome(): HomeCtx {
  const c = useContext(HomeContext);
  if (!c) throw new Error('HomeContext missing');
  return c;
}

export function useSession(): Session | null {
  return useSyncExternalStore(onSession, getSession);
}

export function useSyncState() {
  return useSyncExternalStore(onSync, syncState);
}

/** Current time, refreshed every minute (and when the app comes back to the front). */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    const v = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, []);
  return now;
}

export function todayIn(tz: string, now = Date.now()): Day {
  return localNow(now, tz).day;
}
