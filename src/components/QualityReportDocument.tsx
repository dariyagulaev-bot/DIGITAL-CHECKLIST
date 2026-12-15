import { forwardRef } from 'react';
import { VeroMark } from '@/components/VeroLogo';
import type { QualityReport, ReportRow, RowTone } from '@/services/qualityReport';

/**
 * A4 (210mm) print document for a quality report. All colours are explicit so
 * html2canvas captures it identically in light or dark app themes. Rendered
 * off-screen, then handed to elementToPdf().
 */

const TONE: Record<RowTone, { bg: string; fg: string; bd: string }> = {
  fault: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
  warn: { bg: '#fffbeb', fg: '#92400e', bd: '#fde68a' },
  info: { bg: '#eff5ff', fg: '#1d4ed8', bd: '#bfdbfe' },
  ok: { bg: '#f0fdf4', fg: '#15803d', bd: '#bbf7d0' },
  neutral: { bg: '#f1f5f9', fg: '#334155', bd: '#e2e8f0' },
};

function Badge({ text, tone }: { text: string; tone: RowTone }) {
  const c = TONE[tone];
  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: 11,
        fontWeight: 700,
        padding: '2px 8px',
        borderRadius: 999,
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.bd}`,
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </span>
  );
}

function Row({ row }: { row: ReportRow }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
        padding: '9px 12px',
        borderBottom: '1px solid #eef1f5',
        breakInside: 'avoid',
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{row.primary}</div>
        {row.secondary && (
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{row.secondary}</div>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {(row.badges ?? []).map((b, i) => (
            <Badge key={i} text={b.text} tone={b.tone} />
          ))}
        </div>
        {row.date && <div style={{ fontSize: 11, color: '#94a3b8' }}>{row.date}</div>}
      </div>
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
          color: '#0f172a',
          fontFamily: 'Heebo, Arial, sans-serif',
          padding: '32px 36px',
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            borderBottom: '3px solid #345286',
            paddingBottom: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#0f172a' }}>{report.title}</div>
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>{report.subtitle}</div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
              תקופה: {report.range_label} · הופק: {report.generated_at}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <VeroMark size={30} tone="light" />
            <div style={{ textAlign: 'center', lineHeight: 1.1 }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1, color: '#345286' }}>
                VERO
              </div>
              <div style={{ fontSize: 9, color: '#94a3b8' }}>מערכת בקרה דיגיטלית</div>
            </div>
          </div>
        </div>

        {/* Summary strip */}
        <div style={{ display: 'flex', gap: 10, margin: '18px 0 22px' }}>
          {report.summary.map((s, i) => {
            const c = TONE[s.tone];
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  background: c.bg,
                  border: `1px solid ${c.bd}`,
                  borderRadius: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: 26, fontWeight: 800, color: c.fg }}>{s.value}</div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{s.label}</div>
              </div>
            );
          })}
        </div>

        {/* Groups */}
        {report.groups.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '48px 0',
              color: '#94a3b8',
              fontSize: 14,
              border: '1px dashed #e2e8f0',
              borderRadius: 12,
            }}
          >
            אין נתונים בקטגוריה זו בתקופה שנבחרה — כל הכבוד. ✓
          </div>
        ) : (
          report.groups.map((g, gi) => (
            <div key={gi} style={{ marginBottom: 18, breakInside: 'avoid' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: '#f8fafc',
                  border: '1px solid #e8edf3',
                  borderRadius: '10px 10px 0 0',
                  padding: '8px 12px',
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 800, color: '#1e293b' }}>{g.heading}</div>
                {g.meta && <div style={{ fontSize: 11.5, color: '#64748b' }}>{g.meta}</div>}
              </div>
              <div style={{ border: '1px solid #e8edf3', borderTop: 'none', borderRadius: '0 0 10px 10px' }}>
                {g.rows.map((r, ri) => (
                  <Row key={ri} row={r} />
                ))}
              </div>
            </div>
          ))
        )}

        {/* Footer note */}
        <div
          style={{
            marginTop: 20,
            paddingTop: 10,
            borderTop: '1px solid #eef1f5',
            fontSize: 10,
            color: '#94a3b8',
            textAlign: 'center',
          }}
        >
          דוח זה הופק אוטומטית מתוך VERO · הנתונים משקפים את מצב המערכת בעת ההפקה · אין בו שינוי של
          תוצאה היסטורית.
        </div>
      </div>
    );
  },
);
