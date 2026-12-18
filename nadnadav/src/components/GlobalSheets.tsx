import { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { Avatar, Sheet } from './ui';
import { TaskEditor, TaskSheet } from './TaskBits';
import { useHome } from '../data/hooks';
import { addToShop, setStock } from '../data/actions';
import { useKind } from '../data/store';
import { closeSheet, openSheet, useSheet } from '../lib/bus';
import { listen, splitSpoken, voiceSupported } from '../lib/voice';
import { catById, normName } from '../../shared/catalog';
import { go, toast } from '../router';

export function GlobalSheets() {
  const s = useSheet();
  if (!s) return null;
  switch (s.kind) {
    case 'task': return <TaskSheet id={s.id} />;
    case 'editTask': return <TaskEditor id={s.id} preset={s.preset} />;
    case 'nudge': return <ToLaunch to={s.to} taskId={s.taskId} productId={s.productId} />;
    case 'addMissing': return <AddMissing />;
    case 'search': return <Search />;
    case 'quickAdd': return <QuickAdd />;
  }
}

/** Every "נדנוד" button opens the "שגר נדנוד" screen, pre-filled. */
function ToLaunch({ to, taskId, productId }: { to?: string; taskId?: string; productId?: string }) {
  useEffect(() => { closeSheet(); go('launch', { to, task: taskId, product: productId }); }, [to, taskId, productId]);
  return null;
}

/** One place to mark what ran out: tap = out (goes to the shopping list + partner notified). */
function AddMissing() {
  const products = useKind('product');
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const n = normName(q);
    return products.filter(p => !n || normName(p.name).includes(n)).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.outHistory?.length ?? 0) - (a.outHistory?.length ?? 0) || a.name.localeCompare(b.name, 'he'));
  }, [products, q]);
  return (
    <Sheet open onClose={closeSheet} title="מה נגמר?">
      <div className="stack">
        <input className="input" autoFocus placeholder="חיפוש מוצר…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="chips" style={{ flexWrap: 'wrap' }}>
          {list.slice(0, 40).map(p => (
            <button key={p.id} className={`chip ${p.status === 'out' ? 'on' : ''}`} onClick={() => { if (p.status !== 'out') void setStock(p, 'out'); }}>
              {p.emoji ?? catById(p.category).emoji} {p.name}{p.status === 'out' ? ' ✓' : ''}
            </button>
          ))}
        </div>
        {q.trim() && !list.some(p => normName(p.name) === normName(q)) && (
          <button className="btn soft block" onClick={() => { void addToShop({ name: q.trim() }); setQ(''); }}><Icon name="plus" size={18} /> הוספת ״{q.trim()}״ לרשימת הקניות</button>
        )}
        <button className="btn ghost block" onClick={() => { closeSheet(); go('inventory'); }}>לכל המלאי</button>
      </div>
    </Sheet>
  );
}

function QuickAdd() {
  return (
    <Sheet open onClose={closeSheet} title="הוספה מהירה">
      <div className="grid2">
        <button className="btn soft" onClick={() => openSheet({ kind: 'addMissing' })}>🥚 משהו נגמר</button>
        <button className="btn soft" onClick={() => openSheet({ kind: 'editTask' })}>✅ מטלה</button>
        <button className="btn soft" onClick={() => { closeSheet(); go('shop', { add: 1 }); }}>🛒 לרשימת הקניות</button>
        <button className="btn soft" onClick={() => { closeSheet(); go('launch'); }}>🚀 שגר נדנוד</button>
        <button className="btn soft" onClick={() => { closeSheet(); go('expenses', { add: 1 }); }}>💳 הוצאה</button>
        <button className="btn soft" onClick={() => { closeSheet(); go('calendar', { add: 1 }); }}>📅 אירוע</button>
        <button className="btn soft" onClick={() => { closeSheet(); go('requests', { add: 1 }); }}>💬 בקשה</button>
        {voiceSupported() && <button className="btn soft" onClick={async () => {
          try {
            const text = await listen();
            if (!text) return;
            for (const it of splitSpoken(text)) await addToShop({ name: it.name, qty: it.qty }, true);
            toast(`נוסף לרשימה: ${text}`);
            closeSheet();
          } catch (e) { toast((e as Error).message); }
        }}><Icon name="mic" size={18} /> לרשימה בקול</button>}
      </div>
    </Sheet>
  );
}

function Search() {
  const [q, setQ] = useState('');
  const tasks = useKind('task'), products = useKind('product'), shop = useKind('shop'), recipes = useKind('recipe'), expenses = useKind('expense'), events = useKind('event');
  const { members } = useHome();
  const n = normName(q);
  const hit = (s?: string) => !!s && normName(s).includes(n);
  const results = !n ? [] : [
    ...tasks.filter(t => !t.archived && hit(t.title)).map(t => ({ k: 't' + t.id, icon: t.emoji ?? '✅', title: t.title, sub: 'מטלה', run: () => openSheet({ kind: 'task', id: t.id }) })),
    ...products.filter(p => hit(p.name) || hit(p.brand)).map(p => ({ k: 'p' + p.id, icon: p.emoji ?? '📦', title: p.name, sub: `מלאי · ${catById(p.category).name}`, run: () => { closeSheet(); go('inventory', { id: p.id }); } })),
    ...shop.filter(s => !s.bought && hit(s.name)).map(s => ({ k: 's' + s.id, icon: s.emoji ?? '🛒', title: s.name, sub: 'ברשימת הקניות', run: () => { closeSheet(); go('shop'); } })),
    ...recipes.filter(r => hit(r.name)).map(r => ({ k: 'r' + r.id, icon: r.emoji ?? '🍲', title: r.name, sub: 'מתכון', run: () => { closeSheet(); go('meals', { recipe: r.id }); } })),
    ...expenses.filter(e => hit(e.title)).map(e => ({ k: 'e' + e.id, icon: '💳', title: e.title, sub: `הוצאה · ₪${e.amount}`, run: () => { closeSheet(); go('expenses'); } })),
    ...events.filter(e => hit(e.title)).map(e => ({ k: 'v' + e.id, icon: '📅', title: e.title, sub: `אירוע · ${e.date}`, run: () => { closeSheet(); go('calendar', { day: e.date }); } }))
  ].slice(0, 30);
  return (
    <Sheet open onClose={closeSheet} title="חיפוש">
      <div className="stack">
        <input className="input" autoFocus placeholder="מטלות, מוצרים, מתכונים, הוצאות…" value={q} onChange={e => setQ(e.target.value)} />
        {n && !results.length && <p className="muted center">לא נמצא כלום</p>}
        <div className="card pad0 list">
          {results.map(r => <button key={r.k} className="li tappable" onClick={r.run}><span style={{ fontSize: 22 }}>{r.icon}</span><span className="grow"><div className="t">{r.title}</div><div className="s">{r.sub}</div></span></button>)}
        </div>
        {!n && <div className="row s">{members.map(m => <Avatar key={m.id} m={m} size="sm" />)}<span className="muted small">חיפוש בכל הבית</span></div>}
      </div>
    </Sheet>
  );
}
