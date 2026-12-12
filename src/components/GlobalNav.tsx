import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNavGuard } from '@/context/NavGuardContext';
import { Icon } from './Icon';
import {
  visibleGroups,
  visibleItems,
  itemByKey,
  activeItemKey,
  matchNav,
  type NavItem,
} from '@/nav/navModel';
import { getFavorites, toggleFavorite, getRecents, pushRecent } from '@/nav/navPrefs';

/**
 * GLOBAL navigation: a fixed "תפריט" button in the header that opens an RTL
 * navigation drawer, letting the user jump to ANY permitted area in ≤2 taps
 * from anywhere — without the back button or returning home. It is only a
 * navigation layer: every entry links to an existing route (see navModel). It
 * does NOT replace the back button, and it honours the unsaved-changes guard.
 */
export function GlobalNav() {
  const { user } = useAuth();
  const { attemptNavigate } = useNavGuard();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const uid = user?.id ?? '';
  const [favs, setFavs] = useState<string[]>(() => (uid ? getFavorites(uid) : []));

  // Record a "recent" whenever the route lands on a known nav area.
  useEffect(() => {
    if (!uid) return;
    const key = activeItemKey(location.pathname);
    if (key) pushRecent(uid, key);
  }, [location.pathname, uid]);

  // Close on navigation + reset the query; Esc also closes.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    setQ('');
    setFavs(uid ? getFavorites(uid) : []);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, uid]);

  const groups = useMemo(() => visibleGroups(user), [user]);
  const items = useMemo(() => visibleItems(user), [user]);
  const activeKey = activeItemKey(location.pathname);

  if (!user) return null;

  const allowed = new Set(items.map((i) => i.key));
  const favItems = favs.map((k) => itemByKey(k)).filter((it): it is NavItem => !!it && allowed.has(it.key));
  const recentItems = getRecents(uid)
    .map((k) => itemByKey(k))
    .filter((it): it is NavItem => !!it && allowed.has(it.key) && it.key !== activeKey)
    .slice(0, 5);

  const query = q.trim();
  const results = query ? items.filter((it) => matchNav(it.label, query)) : null;

  const go = (to: string) => {
    setOpen(false);
    attemptNavigate(to);
  };
  const onToggleFav = (key: string) => setFavs(toggleFavorite(uid, key));

  const Row = ({ it, showStar = true }: { it: NavItem; showStar?: boolean }) => {
    const active = it.key === activeKey;
    const fav = favs.includes(it.key);
    return (
      <div
        className={`group flex items-center gap-1 rounded-lg ${active ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
      >
        <button
          onClick={() => go(it.to)}
          className={`flex min-h-[44px] flex-1 items-center gap-2.5 rounded-lg px-3 text-right text-[14.5px] font-medium ${
            active ? 'text-brand-700' : 'text-ink-700'
          }`}
        >
          <Icon name={it.icon} size={18} className={active ? 'text-brand-600' : 'text-ink-400'} />
          <span className="flex-1">{it.label}</span>
          {active && <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />}
        </button>
        {showStar && (
          <button
            onClick={() => onToggleFav(it.key)}
            aria-label={fav ? 'הסר מקיצורים' : 'הצמד לקיצורים'}
            title={fav ? 'הסר מקיצורים' : 'הצמד לקיצורים'}
            className={`me-1 rounded-md p-2 ${fav ? 'text-pending-500' : 'text-ink-300 opacity-0 hover:text-ink-500 group-hover:opacity-100'}`}
          >
            <Icon name={fav ? 'star-filled' : 'star'} size={16} />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="תפריט ניווט"
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13.5px] font-semibold text-navy-100 transition-colors hover:bg-white/10 hover:text-white"
      >
        <Icon name="menu" size={18} />
        <span className="hidden sm:inline">תפריט</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 anim-fade-in" role="dialog" aria-label="תפריט ניווט">
          <div className="absolute inset-0 bg-ink-950/45" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-[86%] max-w-[340px] flex-col border-s border-slate-200 bg-white shadow-modal">
            {/* header */}
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
              <Icon name="menu" size={18} className="text-brand-600" />
              <h2 className="flex-1 text-[16px] font-bold text-ink-900">תפריט ניווט</h2>
              <button
                onClick={() => setOpen(false)}
                aria-label="סגור"
                className="rounded-md p-1.5 text-ink-400 transition-colors hover:bg-slate-100 hover:text-ink-600"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            {/* search */}
            <div className="border-b border-slate-100 p-3">
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3">
                <Icon name="search" size={16} className="text-ink-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="חיפוש בתפריט…"
                  autoFocus
                  className="min-h-[40px] flex-1 bg-transparent text-[14.5px] text-ink-800 outline-none placeholder:text-ink-400"
                />
                {q && (
                  <button onClick={() => setQ('')} aria-label="נקה" className="text-ink-400 hover:text-ink-600">
                    <Icon name="x" size={15} />
                  </button>
                )}
              </div>
            </div>

            {/* body */}
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {results ? (
                results.length ? (
                  <div className="space-y-0.5">
                    {results.map((it) => (
                      <Row key={it.key} it={it} />
                    ))}
                  </div>
                ) : (
                  <div className="py-10 text-center text-[14px] text-ink-400">אין תוצאות לחיפוש.</div>
                )
              ) : (
                <>
                  {favItems.length > 0 && (
                    <Section title="קיצורים שלי">
                      {favItems.map((it) => (
                        <Row key={it.key} it={it} />
                      ))}
                    </Section>
                  )}
                  {recentItems.length > 0 && (
                    <Section title="נפתחו לאחרונה">
                      {recentItems.map((it) => (
                        <Row key={'r-' + it.key} it={it} showStar={false} />
                      ))}
                    </Section>
                  )}
                  {groups.map((g) => (
                    <Section key={g.title} title={g.title}>
                      {g.items.map((it) => (
                        <Row key={it.key} it={it} />
                      ))}
                    </Section>
                  ))}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-ink-400">{title}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}
