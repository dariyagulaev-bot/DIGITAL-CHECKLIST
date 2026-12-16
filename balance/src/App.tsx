import { useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './data/db';
import { repo } from './data/repo';
import { useClock, useSettings } from './data/hooks';
import { dueReminder, showSystemNotification, type Fired } from './domain/reminders';
import { dayTotals } from './domain/nutrition';
import { effectiveTargets } from './domain/targets';
import { dayKey } from './lib/dates';
import { Icon } from './components/Icon';
import { syncPush } from './lib/pushClient';
import { buildPushConfig } from './domain/push';
import { go, onToast, useRoute, type ToastMsg } from './router';
import { Onboarding } from './screens/Onboarding';
import { Home } from './screens/Home';
import { AddMeal } from './screens/AddMeal';
import { Journal } from './screens/Journal';
import { Sweet } from './screens/Sweet';
import { Water } from './screens/Water';
import { Body } from './screens/Body';
import { Activity } from './screens/Activity';
import { Progress } from './screens/Progress';
import { Week } from './screens/Week';
import { Settings } from './screens/Settings';
import { Profile } from './screens/Profile';
import { Foods } from './screens/Foods';
import { Backup } from './screens/Backup';
import { Safety } from './screens/Safety';
import { More } from './screens/More';
import { Lock } from './screens/Lock';
import { MealBuilder, MyMeals } from './screens/MyMeals';
import { Ideas } from './screens/Ideas';

const SCREENS: Record<string, () => ReactNode> = {
  '': Home, add: AddMeal, journal: Journal, sweet: Sweet, water: Water, body: Body, activity: Activity,
  progress: Progress, week: Week, settings: Settings, profile: Profile, foods: Foods, backup: Backup, safety: Safety, more: More,
  meals: MyMeals, 'meals/edit': MealBuilder, ideas: Ideas
};

export function App() {
  const route = useRoute();
  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const profile = useLiveQuery(() => db.profile.get('me'), [], null);
  const [unlocked, setUnlocked] = useState(() => sessionStorage.getItem('balance.unlocked') === '1');

  // Theme
  useEffect(() => {
    const apply = () => {
      const pref = settings?.theme ?? 'auto';
      const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', dark ? '#1A1716' : '#F7F2EC'));
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  // Keep the push server's reminder times in step with settings and meal times (debounced).
  const pushKey = settings?.push?.enabled && profile
    ? JSON.stringify(buildPushConfig(settings, profile, Intl.DateTimeFormat().resolvedOptions().timeZone)) : '';
  useEffect(() => {
    if (!pushKey) return;
    const t = setTimeout(() => { void syncPush(); }, 1500);
    return () => clearTimeout(t);
  }, [pushKey]);

  // A tapped notification may ask an already-open window to navigate.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'open' && typeof e.data.url === 'string') location.href = e.data.url; };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, []);

  // Lock again when the app goes to the background for a while.
  useEffect(() => {
    let hiddenAt = 0;
    const v = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 2 * 60 * 1000) { sessionStorage.removeItem('balance.unlocked'); setUnlocked(false); }
    };
    document.addEventListener('visibilitychange', v);
    return () => document.removeEventListener('visibilitychange', v);
  }, []);

  if (!settings || profile === null) return null;
  if (settings.pinHash && !unlocked) return <Lock s={settings} onUnlock={() => { sessionStorage.setItem('balance.unlocked', '1'); setUnlocked(true); }} />;
  if (!profile) return route.path === 'backup' ? <div className="app"><Backup /></div> : <Onboarding />;

  const Screen = SCREENS[route.path] ?? Home;
  return (
    <>
      <main className="app">
        <ReminderBanner />
        <Screen />
      </main>
      {route.path !== 'add' && route.path !== 'meals/edit' && <TabBar path={route.path} />}
      <Toaster />
    </>
  );
}

function TabBar({ path }: { path: string }) {
  const tab = (p: string, icon: string, label: string) => (
    <button className={`tab ${path === p ? 'on' : ''}`} aria-current={path === p ? 'page' : undefined} onClick={() => go(p)}>
      <Icon name={icon} size={24} /><span>{label}</span>
    </button>
  );
  return (
    <div className="tabbar">
      <nav aria-label="ניווט ראשי">
        {tab('', 'home', 'בית')}
        {tab('journal', 'book', 'יומן')}
        <button className="tab" onClick={() => go('add')} aria-label="מה אכלתי?">
          <span className="tab-add"><Icon name="plus" size={28} stroke={2} /></span><span>מה אכלתי?</span>
        </button>
        {tab('progress', 'chart', 'התקדמות')}
        {tab('more', 'more', 'עוד')}
      </nav>
    </div>
  );
}

function Toaster() {
  const [msg, setMsg] = useState<ToastMsg>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const off = onToast(m => { setMsg(m); clearTimeout(timer); timer = setTimeout(() => setMsg(undefined), m.action ? 5000 : 2600); });
    return () => { off(); clearTimeout(timer); };
  }, []);
  if (!msg) return null;
  return (
    <div className="toast row" role="status" style={{ justifyContent: 'center' }}>
      <span className="grow">{msg.text}</span>
      {msg.action && <button className="btn small" style={{ minHeight: 36 }} onClick={() => { msg.action!.run(); setMsg(undefined); }}>{msg.action.label}</button>}
    </div>
  );
}

/** In-app reminders (and system notifications when allowed). Checked every minute while open. */
function ReminderBanner() {
  const now = useClock();
  const s = useSettings();
  const [shown, setShown] = useState<Fired>();
  useEffect(() => {
    (async () => {
      const today = dayKey(now);
      const [p, meals, water, workouts] = await Promise.all([
        db.profile.get('me'), db.meals.where('date').equals(today).toArray(),
        db.water.where('date').equals(today).toArray(), db.workouts.where('date').equals(today).count()
      ]);
      // No reminders on the very first hour after setup.
      if (!p || now.getTime() - p.createdAt < 3600e3) return;
      const t = effectiveTargets(p);
      const lastWater = water.map(w => new Date(`${today}T${w.time}`).getTime()).sort().pop();
      const fired = dueReminder(s, { lastWaterAt: lastWater, mealsToday: meals, proteinLeft: t.protein - dayTotals(meals).protein, workoutToday: workouts > 0 }, now);
      if (!fired) return;
      await repo.patchSettings({ lastFired: { ...s.lastFired, [fired.kind]: now.getTime() } });
      setShown(fired);
      // With lock-screen push on, the server sends these; avoid duplicates.
      if (s.notifications && !s.push?.enabled && document.visibilityState === 'hidden') showSystemNotification(fired.text);
    })();
  }, [now.getTime()]); // eslint-disable-line
  if (!shown) return null;
  return (
    <div className="banner" role="status">
      <Icon name="bell" />
      <button className="grow" style={{ border: 0, background: 'none', textAlign: 'start', padding: 0 }} onClick={() => { setShown(undefined); go(shown.route); }}>{shown.text}</button>
      <button className="icon-btn flat" aria-label="סגירה" onClick={() => setShown(undefined)}><Icon name="x" size={18} /></button>
    </div>
  );
}
