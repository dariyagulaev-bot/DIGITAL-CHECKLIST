import type { HazardMarker, HazardSeverity } from '@/types';

/**
 * Compact SAFETY marker shown on a check item. Visual only — it never affects
 * the inspection result, faults, or scoring. The signal word, colour and
 * triangle alert symbol follow the product-manual safety convention
 * (ANSI Z535 / ISO 3864): red סכנה, orange אזהרה, yellow זהירות, blue הודעה.
 * Deliberately small — a single inline row, not a block.
 */

const STYLE: Record<HazardSeverity, { word: string; bg: string; fg: string; triInk: string; triangle: boolean }> = {
  danger: { word: 'סכנה', bg: '#c8102e', fg: '#ffffff', triInk: '#ffffff', triangle: true },
  warning: { word: 'אזהרה', bg: '#e35205', fg: '#ffffff', triInk: '#ffffff', triangle: true },
  caution: { word: 'זהירות', bg: '#f0b400', fg: '#1a1a1a', triInk: '#1a1a1a', triangle: true },
  notice: { word: 'הודעה', bg: '#0b5fa5', fg: '#ffffff', triInk: '#ffffff', triangle: false },
};

function Triangle({ color, size = 12 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size * 0.92} viewBox="0 0 34 31" aria-hidden="true" style={{ flex: '0 0 auto' }}>
      <path d="M17 2 32 29 2 29Z" fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" />
      <path d="M17 11v8" stroke={color} strokeWidth={3.2} strokeLinecap="round" />
      <circle cx="17" cy="24" r="1.9" fill={color} />
    </svg>
  );
}

export function HazardMark({ hazard, print = false }: { hazard: HazardMarker; print?: boolean }) {
  const s = STYLE[hazard.severity] ?? STYLE.danger;
  const note = hazard.note?.trim();
  return (
    <div
      className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"
      role="note"
      aria-label={`אזהרת בטיחות: ${s.word}${note ? ' — ' + note : ''}`}
    >
      <span
        className="inline-flex items-center gap-1 rounded font-extrabold"
        style={{
          background: s.bg,
          color: s.fg,
          fontSize: print ? '10.5px' : '11px',
          letterSpacing: '.02em',
          padding: print ? '1px 6px' : '2px 7px',
          lineHeight: 1.25,
        }}
      >
        {s.triangle && <Triangle color={s.triInk} size={print ? 10 : 11} />}
        {s.word}
      </span>
      {note && (
        <span
          className="font-semibold"
          style={{ color: print ? '#333' : s.bg, fontSize: print ? '10.5px' : '12px', lineHeight: 1.3 }}
        >
          {note}
        </span>
      )}
    </div>
  );
}

export default HazardMark;
