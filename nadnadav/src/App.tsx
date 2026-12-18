import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from './components/Icon';
import { Logo, Splash } from './components/Logo';
import { ToastHost } from './components/ui';
import { GlobalSheets } from './components/GlobalSheets';
import { HomeContext, todayIn, useNow, useSession, type HomeCtx } from './data/hooks';
import { useKindLoaded, useKind, patch } from './data/store';
import { openSheet } from './lib/bus';
import { useRoute } from './router';
import { deviceTz } from '../shared/dates';
import { Welcome, Join } from './screens/Setup';
import { Home } from './screens/Home';
import { Shop } from './screens/Shop';
import { Inventory } from './screens/Inventory';
import { Tasks, Since } from './screens/Tasks';
import { Calendar } from './screens/Calendar';
import { More } from './screens/More';
import { Stats, Summary, Achievements } from './screens/Stats';
import { Settings } from './screens/Settings';
import { Phrases } from './screens/Phrases';
import { Expenses } from './screens/Expenses';
import { Maintenance } from './screens/Maintenance';
import { Meals } from './screens/Meals';
import { Activity, Notices, Requests, Nudges } from './screens/Social';
import { Launch } from './screens/Launch';

export function App() {
  const route = useRoute();
  const session = useSession();
  const [splash, setSplash] = useState(true);
  useEffect(() => { const t = setTimeout(() => setSplash(false), 1900); return () => clearTimeout(t); }, []);
  const body = route.path === 'join' ? <><Join route={route} /><ToastHost /></> : !session ? <><Welcome /><ToastHost /></> : <Loaded />;
  return <>{body}{splash && <Splash />}</>;
}

function Loaded() {
  const session = useSession()!;
  const households = useKindLoaded('household');
  const members = useKindLoaded('member');
  const prefs = useKind('prefs');
  const now = useNow();
  const route = useRoute();

  const ctx = useMemo<HomeCtx | null>(() => {
    if (!households?.length || !members?.length) return null;
    const household = households[0];
    const sorted = [...members].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    const me = sorted.find(m => m.id === session.me) ?? sorted[0];
    const tz = me.tz || household.tz || deviceTz();
    return {
      session, household, members: sorted, me, partner: sorted.find(m => m.id !== me.id),
      byId: id => sorted.find(m => m.id === id), today: todayIn(tz, now), now, tz, weekStart: household.weekStart ?? 0
    };
  }, [households, members, session, now]);

  // theme
  const theme = prefs.find(p => p.id === session.me)?.theme ?? 'auto';
  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  // keep my time zone up to date (reminders are sent in my local time)
  useEffect(() => {
    if (ctx && ctx.me.tz !== deviceTz() && ctx.me.id === session.me) void patch('member', ctx.me.id, { tz: deviceTz() });
  }, [ctx?.me.tz]);

  if (!ctx) {
    return (
      <div className="setup center">
        <div style={{ display: 'flex', justifyContent: 'center' }}><Logo size={96} eager /></div>
        <div className="display" style={{ fontSize: 28 }}>{households === undefined ? 'נדנדב' : 'מסנכרנים את הבית…'}</div>
        {households !== undefined && <p className="muted">מורידים את הנתונים מהשרת. אם זה לוקח זמן, בדקו את החיבור לאינטרנט.</p>}
        <ToastHost />
      </div>
    );
  }

  const screens: Record<string, () => ReactNode> = {
    '': () => <Home />,
    shop: () => <Shop route={route} />,
    inventory: () => <Inventory route={route} />,
    tasks: () => <Tasks route={route} />,
    since: () => <Since />,
    calendar: () => <Calendar route={route} />,
    more: () => <More />,
    stats: () => <Stats />,
    summary: () => <Summary route={route} />,
    achievements: () => <Achievements />,
    settings: () => <Settings route={route} />,
    phrases: () => <Phrases route={route} />,
    expenses: () => <Expenses route={route} />,
    maintenance: () => <Maintenance />,
    meals: () => <Meals route={route} />,
    activity: () => <Activity />,
    notices: () => <Notices />,
    requests: () => <Requests route={route} />,
    nudges: () => <Nudges route={route} />,
    launch: () => <Launch route={route} />
  };
  const screen = (screens[route.path] ?? screens[''])();

  return (
    <HomeContext.Provider value={ctx}>
      <main className="app" key={route.path}>{screen}</main>
      <Nav path={route.path} />
      {['', 'tasks', 'shop', 'calendar'].includes(route.path) && (
        <button className="fab" aria-label="הוספה" onClick={() => openSheet({ kind: 'quickAdd' })}><Icon name="plus" size={26} stroke={2.2} /></button>
      )}
      <GlobalSheets />
      <ToastHost />
    </HomeContext.Provider>
  );
}

function Nav({ path }: { path: string }) {
  const shop = useKind('shop').filter(s => !s.bought).length;
  const items = [
    { p: '', icon: 'home', label: 'בית' },
    { p: 'shop', icon: 'cart', label: 'קניות', count: shop },
    { p: 'tasks', icon: 'tasks', label: 'מטלות' },
    { p: 'calendar', icon: 'calendar', label: 'לוח שנה' },
    { p: 'more', icon: 'grid', label: 'עוד' }
  ];
  const active = ['shop', 'tasks', 'calendar', ''].includes(path) ? path : path === 'since' ? 'tasks' : 'more';
  return (
    <nav className="nav" aria-label="ניווט">
      <div className="nav-inner">
        {items.map(i => (
          <a key={i.p} href={`#/${i.p}`} className={active === i.p ? 'on' : ''}>
            <Icon name={i.icon} size={23} />
            {i.label}
            {i.count ? <span className="count">{i.count}</span> : null}
          </a>
        ))}
      </div>
    </nav>
  );
}
