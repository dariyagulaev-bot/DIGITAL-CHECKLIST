import { useState } from 'react';
import { costs } from '../domain/stats';
import { ils } from '../domain/money';
import { categoryName } from '../data/actions';
import { Card, CatIcon, Empty, Head, L, nav, Seg, useStore } from '../ui/core';
import { Select } from '../ui/form';
import { openPerson, Who } from './bits';

export const whole = (n: number) => ils(Math.round(n));
/** עלויות נקיות: כמה עולה כל אחד לחודש ולשנה. בלי מועדים ובלי מעקב מי שולם. */
export function Costs() {
  const s = useStore(), [co, setCo] = useState(''), [v, setV] = useState('person'), all = costs(s).filter(r => !co || r.p.companyId === co), rows = [...all].filter(r => r.total > 0).sort((a, b) => b.total - a.total);
  const fee = rows.reduce((a, r) => a + r.fee, 0), total = rows.reduce((a, r) => a + r.total, 0), cats = new Map<string, number>(); for (const r of rows) for (const [k, n] of r.cats) cats.set(k, (cats.get(k) ?? 0) + n);
  return <><Head title="עלויות" sub="לפי החוזים שבתוקף היום"><button className="btn" onClick={() => nav('reports')}><L.Printer size={17} /><span className="wide-only">דוחות</span></button></Head>
    <div className="kpis three"><div className="kpi"><span>לחודש</span><b>{whole(total)}</b></div><div className="kpi"><span>לשנה</span><b>{whole(total * 12)}</b></div><div className="kpi"><span>חוזים בלבד</span><b>{whole(fee)}</b></div></div>
    <div className="filters"><Seg label="תצוגה" value={v} onChange={setV} items={[['person', 'לפי עובד'], ['cat', 'לפי קטגוריה']]} /><Select label="חברה" value={co} onChange={setCo} options={[['', 'כל החברות'], ...s.list('company').map(c => [c.id, c.name] as [string, string])]} /></div>
    <Card pad={false}>{!rows.length ? <Empty icon={L.Wallet} title="אין עלויות להצגה" /> : v === 'person' ? <div className="scroll"><table className="stack click costs"><thead><tr><th>עובד / קבלן</th><th>חוזה</th><th>נלוות</th><th>לחודש</th><th>לשנה</th></tr></thead><tbody>{rows.map(r => <tr key={r.p.id} tabIndex={0} onClick={() => openPerson(r.p.id, 'categories')} onKeyDown={e => { if (e.key === 'Enter') openPerson(r.p.id, 'categories'); }}><td className="main"><Who id={r.p.id} /></td><td data-l="חוזה" className="n">{whole(r.fee)}</td><td data-l="נלוות" className="n">{whole(r.extras)}</td><td data-l="לחודש" className="n"><b>{whole(r.total)}</b></td><td data-l="לשנה" className="n">{whole(r.total * 12)}</td></tr>)}</tbody></table></div>
      : <div className="scroll"><table className="costs"><thead><tr><th>קטגוריה</th><th>לחודש</th><th>לשנה</th></tr></thead><tbody>{[...cats].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => <tr key={k}><td><span className="who"><CatIcon c={k === 'fee' ? { icon: 'coins', color: 'var(--fee)' } : s.get('category', k)} /><b>{categoryName(s, k)}</b></span></td><td className="n"><b>{whole(n)}</b></td><td className="n">{whole(n * 12)}</td></tr>)}</tbody></table></div>}</Card>
    <p className="muted center">סכומים שאינם חודשיים, כמו ביטוח שנתי, מחולקים שווה בין החודשים.</p></>;
}
