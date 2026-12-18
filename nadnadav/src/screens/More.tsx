import { Icon } from '../components/Icon';
import { Avatar, Top } from '../components/ui';
import { useHome, useSyncState } from '../data/hooks';
import { useKind } from '../data/store';

const ITEMS: { href: string; icon: string; label: string; sub: string }[] = [
  { href: '#/launch', icon: 'poke', label: 'שגר נדנוד', sub: 'התראה אישית לבן/בת הזוג, עכשיו או בתזמון' },
  { href: '#/inventory', icon: 'box', label: 'מלאי הבית', sub: 'מה יש, מה חסר, תוקף' },
  { href: '#/expenses', icon: 'wallet', label: 'הוצאות', sub: 'תשלומים, תקציב והתחשבנות' },
  { href: '#/maintenance', icon: 'wrench', label: 'תחזוקה', sub: 'מכשירים, אחריות, טיפולים' },
  { href: '#/meals', icon: 'chef', label: 'תכנון ארוחות', sub: 'תפריט שבועי ומתכונים' },
  { href: '#/stats', icon: 'chart', label: 'סטטיסטיקות', sub: 'מגמות, שבועות, שעות' },
  { href: '#/summary', icon: 'sparkle', label: 'סיכום שבועי', sub: 'מי הוביל ומה נשאר' },
  { href: '#/achievements', icon: 'trophy', label: 'הישגים ופרסים', sub: 'נקודות, מדליות, פרסים זוגיים' },
  { href: '#/activity', icon: 'feed', label: 'יומן פעילות', sub: 'כל מה שקרה בבית' },
  { href: '#/requests', icon: 'message', label: 'בקשות', sub: 'בקשות קצרות בין שניכם' },
  { href: '#/nudges', icon: 'clock', label: 'היסטוריית נדנודים', sub: 'נשלחו, התקבלו, נפתחו, מתוזמנים' },
  { href: '#/since', icon: 'hourglass', label: 'כמה זמן עבר?', sub: 'מאז הביצוע האחרון' },
  { href: '#/phrases', icon: 'quote', label: 'משפטי נדנוד', sub: 'עריכה, מועדפים והוספה' },
  { href: '#/settings', icon: 'gear', label: 'הגדרות', sub: 'פרופיל, התראות, משק בית, גיבוי' }
];

export function More() {
  const { me, partner, household } = useHome();
  const sync = useSyncState();
  const requests = useKind('request').filter(r => r.to === me.id && ['sent', 'read'].includes(r.status)).length;
  return (
    <div className="stack">
      <Top title="עוד" />
      <a className="card row" href="#/settings" style={{ textDecoration: 'none', color: 'inherit' }}>
        <div className="avatars"><Avatar m={me} />{partner && <Avatar m={partner} />}</div>
        <div className="grow"><b>{household.name}</b><div className="small muted">{sync.status === 'live' ? '● מסונכרן בזמן אמת' : sync.status === 'offline' ? 'לא מחובר · השינויים יישמרו ויסונכרנו' : sync.status === 'unconfigured' ? 'סנכרון לא הוגדר' : sync.status === 'error' ? 'בעיית סנכרון' : 'מסנכרן…'}{sync.pending ? ` · ${sync.pending} ממתינים` : ''}</div></div>
        <Icon name="chev" size={18} className="muted" />
      </a>
      <div className="card pad0 list">
        {ITEMS.map(i => (
          <a key={i.href} className="li tappable" href={i.href}>
            <span className="icon-btn sm flat" style={{ background: 'var(--surface-2)' }}><Icon name={i.icon} size={19} /></span>
            <span className="grow"><div className="t">{i.label}</div><div className="s">{i.sub}</div></span>
            {i.href === '#/requests' && requests > 0 && <span className="pill late">{requests}</span>}
            <Icon name="chev" size={16} className="muted" />
          </a>
        ))}
      </div>
    </div>
  );
}
