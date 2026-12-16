import { forwardRef } from 'react';
import { VeroMark } from '@/components/VeroLogo';
import type { QualityReport, ReportRow, RowTone } from '@/services/qualityReport';

/**
 * A4 (210mm) print document for a quality report. All colours are explicit so
 * html2canvas captures it identically in light or dark app themes. Rendered
 * off-screen, then handed to elementToPdf().
 */

const NAVY = '#2f4868';
const NAVY_SOFT = '#4a648a';
const INK = '#1e293b';
const MUTE = '#64748b';
const FAINT = '#94a3b8';
const HAIRLINE = '#edf1f6';
const PANEL = '#f7f9fc';

// Muted, restrained palette. Accents are desaturated so the document reads
// calm; status colour appears only on thin accent bars and small badges.
const TONE: Record<RowTone, { bg: string; fg: string; bd: string; accent: string }> = {
  fault: { bg: '#fdf3f3', fg: '#a3443c', bd: '#f0d4d2', accent: '#c0564e' },
  warn: { bg: '#fdf8ef', fg: '#8a6418', bd: '#efe1c3', accent: '#bd8a35' },
  info: { bg: '#f1f5fb', fg: '#3a5a86', bd: '#d6e0ef', accent: '#5878a6' },
  ok: { bg: '#f1f8f2', fg: '#3f7347', bd: '#d2e7d6', accent: '#5a9565' },
  neutral: { bg: '#f3f5f8', fg: '#51607a', bd: '#e3e8f0', accent: '#8a98ad' },
};

const BADGE_BORDER = '#dde4ee';

/**
 * Executive-grade status chip: neutral white chip with a dark slate label and
 * a single small colour dot carrying the status. No filled colour blocks — the
 * document reads as a management report, not a dashboard.
 */
function Badge({ text, tone }: { text: string; tone: RowTone }) {
  const c = TONE[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 10.5,
        fontWeight: 600,
        padding: '2px 9px',
        borderRadius: 6,
        background: '#ffffff',
        color: '#3f4a5e',
        border: `1px solid ${BADGE_BORDER}`,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 999,
          background: c.accent,
          flexShrink: 0,
        }}
      />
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
          {(row.badges ?? [])
            .filter((b) => b.text && b.text.trim() !== '' && b.text.trim() !== '—')
            .map((b, i) => (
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
        {/* Masthead — light, with a thin accent rule */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#ffffff',
            padding: '20px 36px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <VeroMark size={30} tone="light" />
            <div style={{ lineHeight: 1.1 }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1.5, color: NAVY }}>
                VERO
              </div>
              <div style={{ fontSize: 9, color: FAINT, letterSpacing: 0.3 }}>
                מערכת בקרה דיגיטלית
              </div>
            </div>
          </div>
          <div
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              color: '#6b7a93',
              letterSpacing: 1,
              background: PANEL,
              border: `1px solid ${HAIRLINE}`,
              borderRadius: 6,
              padding: '4px 11px',
            }}
          >
            דוח איכות ותפעול
          </div>
        </div>

        {/* Thin accent rule */}
        <div style={{ height: 2, background: NAVY }} />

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
              gap: 26,
              padding: '12px 16px',
              background: '#f8fafc',
              border: `1px solid ${HAIRLINE}`,
              borderRadius: 10,
              marginBottom: 22,
              flexWrap: 'wrap',
            }}
          >
            {[
              { label: 'תקופה', value: report.range_label },
              ...(report.filters_label ? [{ label: 'סינון', value: report.filters_label }] : []),
              { label: 'תאריך הנפקה', value: report.generated_at },
            ].map((f, i) => (
              <div key={i} style={{ display: 'flex', gap: 26, alignItems: 'center' }}>
                {i > 0 && <div style={{ width: 1, height: 26, background: '#e2e8f0' }} />}
                <MetaField label={f.label} value={f.value} />
              </div>
            ))}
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
                        top: 10,
                        bottom: 10,
                        right: 0,
                        width: 3,
                        borderRadius: 2,
                        background: c.accent,
                      }}
                    />
                    <div
                      style={{
                        fontSize: 28,
                        fontWeight: 800,
                        color: INK,
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {s.value}
                    </div>
                    <div style={{ fontSize: 11, color: MUTE, marginTop: 6, fontWeight: 500 }}>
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
                    background: PANEL,
                    borderBottom: `1px solid ${HAIRLINE}`,
                    padding: '9px 14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <div
                      style={{
                        width: 3,
                        height: 15,
                        borderRadius: 2,
                        background: NAVY_SOFT,
                      }}
                    />
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: NAVY }}>
                      {g.heading}
                    </div>
                  </div>
                  {g.meta && (
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color: '#6b7a93',
                        background: '#ffffff',
                        border: `1px solid ${HAIRLINE}`,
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
