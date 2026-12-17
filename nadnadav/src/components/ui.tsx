import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { onToast, type ToastMsg } from '../router';
import { useOne } from '../data/store';
import type { Member } from '../../shared/types';

export function Sheet({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="grab" />
        {(title || actions) && (
          <div className="sheet-head">
            {title && <h2>{title}</h2>}
            {actions}
            <button className="icon-btn flat sm" onClick={onClose} aria-label="סגירה"><Icon name="close" size={20} /></button>
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body
  );
}

export function ToastHost() {
  const [msg, setMsg] = useState<(ToastMsg & { k: number }) | null>(null);
  useEffect(() => onToast(m => setMsg({ ...m, k: Date.now() })), []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.action ? 5500 : 2600);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div className="toast" role="status" key={msg.k}>
      <span>{msg.text}</span>
      {msg.action && <button onClick={() => { msg.action!.run(); setMsg(null); }}>{msg.action.label}</button>}
    </div>
  );
}

export function Avatar({ m, size = '', ring }: { m?: Pick<Member, 'name' | 'color' | 'avatar'>; size?: '' | 'sm' | 'xs' | 'lg'; ring?: boolean }) {
  const photo = useOne('photo', m?.avatar && !m.avatar.startsWith('data:') ? m.avatar : undefined);
  const src = m?.avatar?.startsWith('data:') ? m.avatar : photo?.data;
  if (!m) return <div className={`avatar ${size}`} style={{ background: 'var(--gray)' }}>?</div>;
  return (
    <div className={`avatar ${size} ${ring ? 'ring' : ''}`} style={{ background: src ? `url(${src}) center/cover` : m.color, color: ring ? m.color : undefined }} title={m.name}>
      {!src && <span style={{ color: '#fff' }}>{m.name.slice(0, 1)}</span>}
    </div>
  );
}

export function Empty({ emoji = '✨', title, children }: { emoji?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="e">{emoji}</div>
      <div className="t">{title}</div>
      {children && <div className="small">{children}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted tiny">{hint}</small>}
    </label>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle">
      <span className="grow">
        <span>{label}</span>
        {hint && <span className="muted tiny" style={{ display: 'block' }}>{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map(o => <button key={String(o.v)} type="button" className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="chips">
      {options.map(o => <button key={o.v} type="button" className={`chip ${o.v === value ? 'on' : ''}`} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, step = 1 }: { value: number; onChange: (v: number) => void; min?: number; step?: number }) {
  return (
    <span className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, Math.round((value - step) * 100) / 100))} aria-label="פחות">−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.round((value + step) * 100) / 100)} aria-label="יותר">+</button>
    </span>
  );
}

export function Top({ title, sub, back, children }: { title: ReactNode; sub?: ReactNode; back?: boolean | string; children?: ReactNode }) {
  return (
    <header className="top">
      {back && (
        <button className="icon-btn flat" onClick={() => (typeof back === 'string' ? (location.hash = back) : history.length > 1 ? history.back() : (location.hash = '#/'))} aria-label="חזרה">
          <Icon name="back" />
        </button>
      )}
      <div className="grow">
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </header>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="section-title"><h2>{title}</h2>{action}</div>;
}

export function MemberChips({ members, value, onChange, allowBoth, allowRotate }: { members: Member[]; value: string; onChange: (v: string) => void; allowBoth?: boolean; allowRotate?: boolean }) {
  return (
    <div className="chips">
      {members.map(m => (
        <button key={m.id} type="button" className={`chip ${value === m.id ? 'on' : ''}`} onClick={() => onChange(m.id)}>
          <span className="dot" style={{ width: 9, height: 9, borderRadius: 5, background: m.color, display: 'inline-block' }} /> {m.name}
        </button>
      ))}
      {allowBoth && <button type="button" className={`chip ${value === 'both' ? 'on' : ''}`} onClick={() => onChange('both')}>שנינו</button>}
      {allowRotate && <button type="button" className={`chip ${value === 'rotate' ? 'on' : ''}`} onClick={() => onChange('rotate')}>מתחלף ⇄</button>}
    </div>
  );
}

export function DemoTag({ show }: { show?: boolean }) {
  return show ? <span className="demo-tag">הדגמה</span> : null;
}

export function PhotoView({ id }: { id?: string }) {
  const p = useOne('photo', id);
  if (!id) return null;
  if (!p) return <div className="muted small">התמונה נטענת…</div>;
  return <img className="photo-thumb" src={p.data} alt="" />;
}
