import { Icon } from '../components/Icon';
import { Top } from '../components/ui';
import { go } from '../router';

const ITEMS: [string, string, string][] = [
  ['meals', 'pot', 'הארוחות שלי'],
  ['ideas', 'sparkle', 'רעיונות לארוחות ומתכונים'],
  ['water', 'drop', 'מעקב מים'],
  ['sweet', 'candy', 'בא לי מתוק'],
  ['body', 'scale', 'משקל והיקפים'],
  ['activity', 'dumbbell', 'פעילות ואימונים'],
  ['week', 'calendar', 'סיכום שבועי'],
  ['foods', 'apple', 'מאגר המאכלים'],
  ['profile', 'user', 'פרופיל ויעדים'],
  ['settings', 'bell', 'הגדרות והתראות'],
  ['backup', 'download', 'גיבוי ושחזור'],
  ['safety', 'shield', 'בטיחות ובריאות']
];

export function More() {
  return (
    <div className="stack">
      <Top title="עוד" />
      <div className="card stack" style={{ gap: 0 }}>
        {ITEMS.map(([r, i, l]) => (
          <button key={r} className="li card-link" style={{ background: 'none' }} onClick={() => go(r)}>
            <span className="bubble"><Icon name={i} size={20} /></span><span className="grow">{l}</span><Icon name="chev" className="chev" />
          </button>
        ))}
      </div>
      <div className="faint center">BALANCE · בדרך שלי · גרסה 0.1 · הנתונים נשמרים רק במכשיר</div>
    </div>
  );
}
