import { useEffect, useState } from 'react';
import type { Settings } from '../data/types';
import { checkPin, verifyBiometric } from '../lib/lock';
import { wipeAll } from '../data/backup';
import { Icon } from '../components/Icon';

export function Lock({ s, onUnlock }: { s: Settings; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => { if (s.biometricId) bio(); }, []); // eslint-disable-line
  async function bio() { if (s.biometricId && await verifyBiometric(s.biometricId)) onUnlock(); }

  async function press(d: string) {
    const next = (pin + d).slice(0, 8);
    setPin(next); setErr(false);
    if (next.length >= 4 && await checkPin(next, s.pinSalt!, s.pinHash!)) onUnlock();
    else if (next.length === 8) { setErr(true); setPin(''); setTries(t => t + 1); }
  }

  return (
    <div className="lock">
      <div className="display" style={{ fontSize: 30, letterSpacing: 2, color: 'var(--rose-ink)' }}>BALANCE</div>
      <div className="muted">{err ? 'הקוד לא נכון, נסי שוב' : 'הזיני את הקוד'}</div>
      <div className="pin-dots" aria-label={`${pin.length} ספרות הוזנו`}>{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} onClick={() => press(d)}>{d}</button>)}
        {s.biometricId ? <button className="flat" aria-label="זיהוי ביומטרי" onClick={bio}><Icon name="lock" /></button> : <span />}
        <button onClick={() => press('0')}>0</button>
        <button className="flat" onClick={() => setPin(p => p.slice(0, -1))} aria-label="מחיקה">מחיקה</button>
      </div>
      {pin.length >= 4 && <button className="btn text" onClick={() => { setErr(true); setPin(''); setTries(t => t + 1); }}>אישור</button>}
      {tries >= 3 && <button className="btn text" style={{ color: 'var(--ink-3)' }} onClick={async () => {
        if (confirm('שכחת את הקוד? אפשר רק למחוק את כל הנתונים במכשיר ולהתחיל מחדש (ואז לשחזר מגיבוי). להמשיך?')) { await wipeAll(); location.reload(); }
      }}>שכחתי את הקוד</button>}
    </div>
  );
}
