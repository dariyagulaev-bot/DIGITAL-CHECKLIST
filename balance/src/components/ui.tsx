import { useEffect, type ReactNode } from 'react';
import { Icon } from './Icon';
import type { Note } from '../domain/feedback';
import { go } from '../router';

export function Top({ title, sub, back, action }: { title: string; sub?: string; back?: boolean | string; action?: ReactNode }) {
  return (
    <header className="top">
      {back !== undefined && back !== false && (
        <button className="icon-btn" aria-label="חזרה" onClick={() => (typeof back === 'string' ? go(back) : history.back())}>
          <Icon name="back" />
        </button>
      )}
      <div className="grow">
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {action}
    </header>
  );
}

export function Bar({ value, tone = '', label }: { value: number; tone?: '' | 'sage' | 'water' | 'amber'; label?: string }) {
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className={`bar ${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <i style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Ring({ value, size = 120, stroke = 10, color = 'var(--rose)', children, label }: {
  value: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label?: string;
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size}>
        <circle className="trk" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} stroke={color} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset .5s' }} />
      </svg>
      <div className="ring-in">{children}</div>
    </div>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: ReactNode; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="toggle">
      <div className="grow">
        <div>{label}</div>
        {hint && <div className="faint">{hint}</div>}
      </div>
      <button className="switch" role="switch" aria-checked={checked} aria-label={typeof label === 'string' ? label : undefined} onClick={() => onChange(!checked)} />
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function Scale({ value, onChange, count = 5, labels }: { value?: number; onChange: (v: number) => void; count?: number; labels?: [string, string] }) {
  return (
    <div>
      <div className={`scale ${count === 10 ? 'scale10' : ''}`} role="radiogroup">
        {Array.from({ length: count }, (_, i) => i + 1).map(n => (
          <button key={n} role="radio" aria-checked={value === n} className={value === n ? 'on' : ''} onClick={() => onChange(n)}>{n}</button>
        ))}
      </div>
      {labels && <div className="row between faint" style={{ marginTop: 4 }}><span>{labels[0]}</span><span>{labels[1]}</span></div>}
    </div>
  );
}

export function NumField({ label, value, onChange, step = 1, min, max, suffix }: {
  label: string; value: number | undefined; onChange: (v: number | undefined) => void; step?: number; min?: number; max?: number; suffix?: string;
}) {
  const clamp = (v: number) => Math.round(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)) * 100) / 100;
  return (
    <label className="field">
      <span>{label}{suffix ? ` (${suffix})` : ''}</span>
      <div className="stepper">
        <button type="button" aria-label="הפחתה" onClick={() => onChange(clamp((value ?? min ?? 0) - step))}>−</button>
        <input className="input num" inputMode="decimal" value={value ?? ''} aria-label={label}
          onChange={e => { const t = e.target.value.replace(',', '.'); onChange(t === '' ? undefined : Number(t)); }} />
        <button type="button" aria-label="הוספה" onClick={() => onChange(clamp((value ?? min ?? 0) + step))}>+</button>
      </div>
    </label>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </>
  );
}

const NOTE_ICON: Record<Note['tone'], string> = { good: 'check', tip: 'leaf', info: 'info', care: 'heart' };

export function Notes({ notes }: { notes: Note[] }) {
  if (!notes.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {notes.map((n, i) => (
        <div key={i} className={`note ${n.tone}`}><Icon name={NOTE_ICON[n.tone]} size={18} /><span>{n.text}</span></div>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
