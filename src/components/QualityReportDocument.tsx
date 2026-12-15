import { forwardRef } from 'react';
import { VeroMark } from '@/components/VeroLogo';
import type { QualityReport, ReportRow, RowTone } from '@/services/qualityReport';

/**
 * A4 (210mm) print document for a quality report. All colours are explicit so
 * html2canvas captures it identically in light or dark app themes. Rendered
 * off-screen, then handed to elementToPdf().
 */

const NAVY = '#1e3a5f';
const NAVY_SOFT = '#345286';
const INK = '#0f172a';
const MUTE = '#64748b';
const FAINT = '#94a3b8';
const HAIRLINE = '#e8edf3';

const TONE: Record<RowTone, { bg: string; fg: string; bd: string; accent: string }> = {
  fault: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca', accent: '#dc2626' },
  warn: { bg: '#fffbeb', fg: '#92400e', bd: '#fde68a', accent: '#d97706' },
  info: { bg: '#eff5ff', fg: '#1d4ed8', bd: '#bfdbfe', accent: '#2563eb' },
  ok: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0', accent: '#16a34a' },
  neutral: { bg: '#f1f5f9', fg: '#334155', bd: '#e2e8f0', accent: '#64748b' },
};

function Badge({ text, tone }: { text: string; tone: RowTone }) {
  const c = TONE[tone];
  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: 10.5,
        fontWeight: 700,
        padding: '2px 9px',
        borderRadius: 999,
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.bd}`,
        whiteSpace: 'nowrap',
        letterSpacing: 0.2,
      }}
    >
      {text}
    </span>
  );
}

function Row({ row, index }: { row: ReportRow; index: number }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
        padding: '10px 14px',
        background: index % 2 === 1 ? '#fafbfc' : '#ffffff',
        borderTop: index === 0 ? 'none' : `1px solid ${HAIRLINE}`,
        breakInside: 'avoid',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: 1 }}>
        <div
          style={{
            flexShrink: 0,
            fontSize: 10.5,
            fontWeight: 700,
            color: FAINT,
            minWidth: 18,
            textAlign: 'center',
            marginTop: 1,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {index + 1}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: INK, lineHeight: 1.35 }}>
            {row.primary}
          </div>
          {row.secondary && (
            <div style={{ fontSize: 11.5, color: MUTE, marginTop: 2, lineHeight: 1.4 }}>
              {row.secondary}
            </div>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {(row.badges ?? []).map((b, i) => (
            <Badge key={i} text={b.text} tone={b.tone} />
          ))}
        </div>
        {row.date && (
          <div style={{ fontSize: 10.5, color: FAINT, fontVariantNumeric: 'tabular-nums' }}>
            {row.date}
          </div>
        )}
      </div>
    </div>
  );
}

function MetaField({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ fontSize: 9, fontWeight: 700, color: FAINT, letterSpacing: 0.6 }}>
        {label}
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>{value}</div>
    </div>
  );
}

export const QualityReportDocument = forwardRef<HTMLDivElement, { report: QualityReport }>(
  function QualityReportDocument({ report }, ref) {
    return (
      <div
        ref={ref}
        dir="rtl"
        style={{
          width: 794,
          background: '#ffffff',
          color: INK,
          fontFamily: 'Heebo, Arial, sans-serif',
          boxSizing: 'border-box',
        }}
      >
        {/* Masthead band */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: NAVY,
            padding: '16px 36px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <VeroMark size={32} tone="dark" />
            <div style={{ lineHeight: 1.05 }}>
              <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 2, color: '#ffffff' }}>
                VERO
              </div>
              <div style={{ fontSize: 9.5, color: '#9fb4d4', letterSpacing: 0.3 }}>
                מערכת בקרה דיגיטלית
              </div>
            </div>
          </div>
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#9fb4d4',
              letterSpacing: 1,
              border: '1px solid #3c5a85',
              borderRadius: 6,
              padding: '4px 10px',
            }}
          >
            דוח איכות ותפעול
          </div>
        </div>

        {/* Thin accent rule */}
        <div style={{ height: 3, background: NAVY_SOFT }} />

        <div style={{ padding: '26px 36px 32px' }}>
          {/* Title block */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 26, fontWeight: 800, color: INK, lineHeight: 1.15 }}>
              {report.title}
            </div>
            {report.subtitle && (
              <div style={{ fontSize: 13, color: MUTE, marginTop: 5 }}>{report.subtitle}</div>
            )}
          </div>

          {/* Meta ribbon */}
          <div
            style={{
              display: 'flex',
              gap: 32,
              padding: '12px 16px',
              background: '#f8fafc',
              border: `1px solid ${HAIRLINE}`,
              borderRadius: 10,
              marginBottom: 22,
            }}
          >
            <MetaField label="תקופה" value={report.range_label} />
            <div style={{ width: 1, background: '#e2e8f0' }} />
            <MetaField label="הופק בתאריך" value={report.generated_at} />
          </div>

          {/* Summary KPI cards */}
          {report.summary.length > 0 && (
            <div style={{ display: 'flex', gap: 12, marginBottom: 26 }}>
              {report.summary.map((s, i) => {
                const c = TONE[s.tone];
                return (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      position: 'relative',
                      background: '#ffffff',
                      border: `1px solid ${HAIRLINE}`,
                      borderRadius: 12,
                      padding: '14px 16px 14px 16px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        right: 0,
                        width: 4,
                        background: c.accent,
                      }}
                    />
                    <div
                      style={{
                        fontSize: 30,
                        fontWeight: 800,
                        color: c.fg,
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {s.value}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 6, fontWeight: 500 }}>
                      {s.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Groups */}
          {report.groups.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '52px 0',
                color: '#64748b',
                fontSize: 14,
                fontWeight: 600,
                border: `1px dashed #cbd5e1`,
                borderRadius: 12,
                background: '#f8fafc',
              }}
            >
              אין נתונים בקטגוריה זו בתקופה שנבחרה — כל הכבוד. ✓
            </div>
          ) : (
            report.groups.map((g, gi) => (
              <div
                key={gi}
                style={{
                  marginBottom: 16,
                  breakInside: 'avoid',
                  border: `1px solid ${HAIRLINE}`,
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: NAVY,
                    padding: '9px 14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <div
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 2,
                        background: NAVY_SOFT,
                        boxShadow: '0 0 0 3px rgba(255,255,255,0.12)',
                      }}
                    />
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#ffffff' }}>
                      {g.heading}
                    </div>
                  </div>
                  {g.meta && (
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: '#cfdcef',
                        background: 'rgba(255,255,255,0.08)',
                        border: '1px solid rgba(255,255,255,0.14)',
                        borderRadius: 999,
                        padding: '2px 10px',
                      }}
                    >
                      {g.meta}
                    </div>
                  )}
                </div>
                <div style={{ background: '#ffffff' }}>
                  {g.rows.map((r, ri) => (
                    <Row key={ri} row={r} index={ri} />
                  ))}
                </div>
              </div>
            ))
          )}

          {/* Footer note */}
          <div
            style={{
              marginTop: 24,
              paddingTop: 12,
              borderTop: `1px solid ${HAIRLINE}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div style={{ fontSize: 9.5, color: FAINT, lineHeight: 1.5 }}>
              דוח זה הופק אוטומטית מתוך VERO · הנתונים משקפים את מצב המערכת בעת ההפקה · אין בו שינוי
              של תוצאה היסטורית.
            </div>
            <div
              style={{
                flexShrink: 0,
                fontSize: 9.5,
                fontWeight: 800,
                color: NAVY_SOFT,
                letterSpacing: 1.5,
              }}
            >
              VERO
            </div>
          </div>
        </div>
      </div>
    );
  },
);
