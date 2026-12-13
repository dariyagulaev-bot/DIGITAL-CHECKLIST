import type { IconName } from '@/components/Icon';
import type { UserWithRoles } from '@/types';
import { isAdmin, canApprove, canPerform, isCertifier } from '@/services/rbac';

/**
 * The single source of truth for the GLOBAL navigation drawer: every area a user
 * can reach, grouped, each mapped to an EXISTING route with a permission
 * predicate. The drawer only ever links to these routes — it creates no new
 * screens. Keep this in sync with the routes in App.tsx.
 */
export interface NavItem {
  key: string; // stable id for favorites/recents
  label: string;
  to: string;
  icon: IconName;
  /** Exact-match highlight (for index routes like "/" and "/admin"). */
  end?: boolean;
  /** Who may see this entry. Absent = any authenticated user. */
  can?: (u: UserWithRoles) => boolean;
}
export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'ראשי',
    items: [
      { key: 'home', label: 'מסך הבית', to: '/', icon: 'clipboard-check', end: true },
      { key: 'my', label: 'הבד״חים שלי', to: '/my', icon: 'file' },
    ],
  },
  {
    title: 'בד״חים',
    items: [
      { key: 'new', label: 'בד״ח חדש', to: '/new', icon: 'plus', can: canPerform },
      { key: 'pending', label: 'ממתינים לאישור', to: '/pending', icon: 'clock', can: canApprove },
      { key: 'history', label: 'היסטוריית בד״חים', to: '/history', icon: 'history' },
    ],
  },
  {
    title: 'תקלות',
    items: [
      { key: 'tracking', label: 'תקלות במעקב', to: '/tracking', icon: 'alert' },
    ],
  },
  {
    title: 'הסמכות',
    items: [
      { key: 'my-certs', label: 'ההסמכות שלי', to: '/my-certifications', icon: 'shield-check' },
      { key: 'certificates', label: 'תעודות הסמכה', to: '/certificates', icon: 'file' },
      { key: 'exams', label: 'מבחני הסמכה', to: '/exams', icon: 'clipboard-check' },
      { key: 'certify', label: 'אישור הסמכות', to: '/certify', icon: 'pen', can: isCertifier },
      { key: 'renewals', label: 'אישור רענונים', to: '/renewals', icon: 'refresh' },
    ],
  },
  {
    title: 'ניהול',
    items: [
      { key: 'admin', label: 'לוח בקרה', to: '/admin', icon: 'clipboard-check', end: true, can: isAdmin },
      { key: 'admin-quality', label: 'לוח איכות ותפעול', to: '/admin/quality', icon: 'sparkle', can: isAdmin },
      { key: 'admin-users', label: 'משתמשים', to: '/admin/users', icon: 'users', can: isAdmin },
      { key: 'admin-certs', label: 'ניהול הסמכות', to: '/admin/certifications', icon: 'shield-check', can: isAdmin },
      { key: 'admin-cert-templates', label: 'עיצוב תעודות', to: '/admin/certificate-templates', icon: 'file', can: isAdmin },
      { key: 'admin-exams', label: 'ניהול מבחנים', to: '/admin/exams', icon: 'clipboard-check', can: isAdmin },
      { key: 'admin-renewals', label: 'ניהול רענונים', to: '/admin/renewals', icon: 'refresh', can: isAdmin },
      { key: 'admin-systems', label: 'סוגי מערכת', to: '/admin/systems', icon: 'database', can: isAdmin },
      { key: 'admin-units', label: 'מספרי מערכת', to: '/admin/units', icon: 'layers', can: isAdmin },
      { key: 'admin-ranks', label: 'דרגי בדיקה', to: '/admin/ranks', icon: 'shield-check', can: isAdmin },
      { key: 'admin-hierarchy', label: 'היררכיית דרגים', to: '/admin/hierarchy', icon: 'layers', can: isAdmin },
      { key: 'admin-templates', label: 'תבניות בד״ח', to: '/admin/templates', icon: 'file', can: isAdmin },
      { key: 'admin-subsystems', label: 'תתי־מערכת פיזיות', to: '/admin/subsystems', icon: 'grip', can: isAdmin },
      { key: 'admin-maintenance', label: 'לוח בקרת תחזוקה', to: '/admin/maintenance', icon: 'alert', can: isAdmin },
      { key: 'admin-treatment', label: 'משימות טיפול וחקר', to: '/admin/treatment', icon: 'clipboard-check', can: isAdmin },
      { key: 'admin-schedules', label: 'תדירות בדיקות', to: '/admin/schedules', icon: 'clock', can: isAdmin },
      { key: 'admin-devices', label: 'מכשירים וסנכרון', to: '/admin/devices', icon: 'refresh', can: isAdmin },
      { key: 'admin-settings', label: 'הגדרות מערכת', to: '/admin/settings', icon: 'settings', can: isAdmin },
      { key: 'admin-backup', label: 'גיבוי ושחזור', to: '/admin/backup', icon: 'download', can: isAdmin },
      { key: 'admin-audit-mode', label: 'מצב ביקורת', to: '/admin/audit-mode', icon: 'shield-check', can: isAdmin },
      { key: 'admin-audit', label: 'יומן ביקורת', to: '/admin/audit', icon: 'history', can: isAdmin },
    ],
  },
];

/** Groups filtered to what this user may see (empty groups dropped). */
export function visibleGroups(user: UserWithRoles | null): NavGroup[] {
  if (!user) return [];
  return NAV_GROUPS.map((g) => ({
    title: g.title,
    items: g.items.filter((it) => !it.can || it.can(user)),
  })).filter((g) => g.items.length > 0);
}

/** Flat list of items this user may see — for search, favorites and recents. */
export function visibleItems(user: UserWithRoles | null): NavItem[] {
  return visibleGroups(user).flatMap((g) => g.items);
}

const stripMarks = (s: string) => s.replace(/[״"'`־\-]/g, '').trim();
function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/**
 * Forgiving menu search: matches a substring, or any word that shares a prefix
 * with the query — so Hebrew inflections work (e.g. "תעודה" finds "תעודות",
 * 'בד"ח' finds "היסטוריית בד״חים"). Offline, no index.
 */
export function matchNav(label: string, query: string): boolean {
  const L = stripMarks(label);
  const Q = stripMarks(query);
  if (!Q) return true;
  if (L.includes(Q)) return true;
  const need = Math.min(Q.length, 3);
  return L.split(/\s+/).some((w) => commonPrefix(w, Q) >= need);
}

export function itemByKey(key: string): NavItem | undefined {
  for (const g of NAV_GROUPS) {
    const it = g.items.find((x) => x.key === key);
    if (it) return it;
  }
  return undefined;
}

/** The nav item that best matches the current pathname (longest match wins). */
export function activeItemKey(pathname: string): string | null {
  let best: { key: string; len: number } | null = null;
  for (const g of NAV_GROUPS) {
    for (const it of g.items) {
      const match = it.end ? pathname === it.to : pathname === it.to || pathname.startsWith(it.to + '/');
      if (match && (!best || it.to.length > best.len)) best = { key: it.key, len: it.to.length };
    }
  }
  return best?.key ?? null;
}
