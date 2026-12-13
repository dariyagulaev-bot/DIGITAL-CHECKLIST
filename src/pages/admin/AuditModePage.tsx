import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Icon } from '@/components/Icon';
import { Spinner, EmptyState } from '@/components/ui';
import { isAdmin } from '@/services/rbac';
import { listAllForms } from '@/services/forms';
import { dots } from '@/services/dates';
import {
  buildAuditPackage,
  auditPackageToBundle,
  qualStatusLabel,
  type AuditPackage,
  type FindingLevel,
  type IntegrityFinding,
} from '@/services/auditPackage';
import { FormStatus, faultSeverityLabel } from '@/types';
import type { CompletedForm } from '@/types';

function verdictCls(l: FindingLevel): string {
  if (l === 'fail') return 'border-fault-300 bg-fault-50 text-fault-700';
  if (l === 'warn') return 'border-pending-300 bg-pending-50 text-pending-800';
  return 'border-ok-300 bg-ok-50 text-ok-700';
}
function verdictLabel(l: FindingLevel): string {
  if (l === 'fail') return 'נמצאו ממצאים מהותיים';
  if (l === 'warn') return 'נמצאו הערות לבדיקה';
  return 'כל הבקרות תקינות';
}
function findingIcon(l: FindingLevel) {
  if (l === 'fail') return <Icon name="x" className="h-4 w-4 text-fault-600" />;
  if (l === 'warn') return <Icon name="alert" className="h-4 w-4 text-pending-600" />;
  return <Icon name="check" className="h-4 w-4 text-ok-600" />;
}

function FindingRow({ f }: { f: IntegrityFinding }) {
  return (
    <li className="flex items-start gap-2 rounded-lg border border-ink-100 bg-white px-3 py-2">
      <span className="mt-0.5 shrink-0">{findingIcon(f.level)}</span>
      <div className="min-w-0">
        <div className="text-sm font-medium text-ink-800">{f.label}</div>
        {f.detail && <div className="text-xs text-ink-500">{f.detail}</div>}
      </div>
    </li>
  );
}

export default function AuditModePage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const admin = isAdmin(user);

  const [forms, setForms] = useState<CompletedForm[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pkg, setPkg] = useState<AuditPackage | null>(null);
  const [loadingPkg, setLoadingPkg] = useState(false);

  useEffect(() => {
    if (!admin) return;
    (async () => {
      const all = await listAllForms();
      setForms(all.filter((f) => f.status === FormStatus.APPROVED));
      setLoadingList(false);
    })();
  }, [admin]);

  useEffect(() => {
    if (!selectedId) {
      setPkg(null);
      return;
    }
    setLoadingPkg(true);
    (async () => {
      const p = await buildAuditPackage(selectedId);
      setPkg(p);
      setLoadingPkg(false);
    })();
  }, [selectedId]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return forms;
    return forms.filter((f) =>
      [f.number, f.name, f.system_name_snapshot, f.unit_name_snapshot, f.template_name_snapshot]
        .filter(Boolean)
        .some((s) => s!.toLowerCase().includes(needle)),
    );
  }, [forms, q]);

  function exportBundle() {
    if (!pkg) return;
    const blob = new Blob([auditPackageToBundle(pkg)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${pkg.form.number || pkg.form.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('חבילת הביקורת יוצאה', 'ok');
  }

  if (!admin) {
    return (
      <div className="p-6">
        <EmptyState icon="lock" title="אין הרשאה" hint="מצב ביקורת זמין למנהלי מערכת בלבד." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <Icon name="shield-check" className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-ink-900">מצב ביקורת</h1>
          <p className="text-sm text-ink-500">
            שחזור מלא של בד״ח מאושר למבקר — תבנית מוקפאת, הסמכות וכיול במועד הבדיקה, ושרשרת ביקורת.
          </p>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-[320px_1fr]">
        {/* Form picker */}
        <aside className="no-print rounded-2xl border border-ink-100 bg-ink-50 p-3">
          <div className="relative mb-2">
            <Icon
              name="search"
              className="pointer-events-none absolute top-2.5 start-2.5 h-4 w-4 text-ink-400"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="חיפוש בד״ח מאושר…"
              className="w-full rounded-lg border border-ink-200 bg-white py-2 ps-8 pe-3 text-sm outline-none focus:border-brand-400"
            />
          </div>
          {loadingList ? (
            <Spinner label="טוען בד״חים…" />
          ) : filtered.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-ink-400">לא נמצאו בד״חים מאושרים.</p>
          ) : (
            <ul className="max-h-[70vh] space-y-1 overflow-auto pe-1">
              {filtered.map((f) => (
                <li key={f.id}>
                  <button
                    onClick={() => setSelectedId(f.id)}
                    className={`w-full rounded-lg border px-3 py-2 text-start transition ${
                      selectedId === f.id
                        ? 'border-brand-300 bg-brand-50'
                        : 'border-transparent bg-white hover:border-ink-200'
                    }`}
                  >
                    <div className="text-sm font-semibold text-ink-800">
                      {f.number || '—'} · {f.template_name_snapshot}
                    </div>
                    <div className="text-xs text-ink-500">
                      {f.system_name_snapshot}
                      {f.unit_name_snapshot ? ` · ${f.unit_name_snapshot}` : ''} · {dots(f.date)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Package view */}
        <section>
          {!selectedId ? (
            <EmptyState
              icon="shield-check"
              title="בחר בד״ח לביקורת"
              hint="בחירת בד״ח מאושר תציג חבילת ביקורת מלאה הניתנת לייצוא."
            />
          ) : loadingPkg ? (
            <Spinner label="מרכיב חבילת ביקורת…" />
          ) : !pkg ? (
            <EmptyState icon="alert" title="לא ניתן לטעון" hint="הבד״ח לא נמצא." />
          ) : (
            <AuditPackageView pkg={pkg} onExport={exportBundle} />
          )}
        </section>
      </div>
    </div>
  );
}

function AuditPackageView({ pkg, onExport }: { pkg: AuditPackage; onExport: () => void }) {
  const { form } = pkg;
  return (
    <div className="space-y-4">
      {/* Verdict + actions */}
      <div className={`rounded-2xl border p-4 ${verdictCls(pkg.verdict)}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon name="shield-check" className="h-5 w-5" />
            <span className="font-bold">{verdictLabel(pkg.verdict)}</span>
          </div>
          <div className="no-print flex gap-2">
            <button
              onClick={onExport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/70 px-3 py-1.5 text-sm font-medium text-ink-800 ring-1 ring-ink-200 hover:bg-white"
            >
              <Icon name="download" className="h-4 w-4" /> ייצוא חבילה (JSON)
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/70 px-3 py-1.5 text-sm font-medium text-ink-800 ring-1 ring-ink-200 hover:bg-white"
            >
              <Icon name="printer" className="h-4 w-4" /> הדפסה / PDF
            </button>
          </div>
        </div>
      </div>

      {/* Form header */}
      <div className="rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="mb-2 text-lg font-bold text-ink-900">
          {form.number || '—'} · {form.template_name_snapshot}
        </h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
          <Field label="מערכת" value={form.system_name_snapshot} />
          <Field label="יחידה" value={form.unit_name_snapshot || '—'} />
          <Field label="דרג" value={form.rank_name_snapshot || '—'} />
          <Field label="תאריך בדיקה" value={dots(form.date)} />
          <Field label="גרסת תבנית" value={`v${form.template_version_snapshot}`} />
          <Field label="אושר" value={form.approved_at ? dots(form.approved_at) : '—'} />
        </dl>
      </div>

      {/* Integrity findings */}
      <Section title="בקרות תקינות" icon="shield-check">
        <ul className="space-y-1.5">
          {pkg.findings.map((f) => (
            <FindingRow key={f.key} f={f} />
          ))}
        </ul>
      </Section>

      {/* People + qualification-at-time */}
      <Section title="מבצעים ומאשר — הסמכה במועד הבדיקה" icon="users">
        <div className="space-y-2">
          {pkg.people.map((p) => (
            <div
              key={p.role + (p.user_id ?? '')}
              className="flex items-center justify-between rounded-lg border border-ink-100 bg-white px-3 py-2"
            >
              <div>
                <div className="text-sm font-medium text-ink-800">
                  {p.name}{' '}
                  <span className="text-xs text-ink-400">
                    (
                    {p.role === 'approver'
                      ? 'מאשר'
                      : p.role === 'performer2'
                        ? 'מבצע 2'
                        : 'מבצע 1'}
                    )
                  </span>
                </div>
                <div className="text-xs text-ink-500">{qualStatusLabel(p.qual.status)}</div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                  p.qual.status === 'valid'
                    ? 'bg-ok-50 text-ok-700'
                    : p.qual.status === 'unknown'
                      ? 'bg-slate-100 text-slate-500'
                      : 'bg-fault-50 text-fault-700'
                }`}
              >
                {p.qual.status === 'valid'
                  ? 'בתוקף'
                  : p.qual.status === 'expired'
                    ? 'פג תוקף'
                    : p.qual.status === 'not_yet'
                      ? 'טרם הוסמך'
                      : p.qual.status === 'none'
                        ? 'אין רישום'
                        : 'לא ידוע'}
              </span>
            </div>
          ))}
        </div>
      </Section>

      {/* Calibration */}
      {pkg.calibration.length > 0 && (
        <Section title="כיול ציוד במועד הבדיקה" icon="clock">
          <div className="space-y-2">
            {pkg.calibration.map((c) => (
              <div key={c.task_id} className="rounded-lg border border-ink-100 bg-white px-3 py-2">
                <div className="text-sm font-medium text-ink-800">{c.part}</div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {c.checks.map((chk, i) => (
                    <li key={i} className="flex items-center justify-between">
                      <span className="text-ink-600">
                        {chk.item}
                        {chk.serial_number ? ` · מס״ד ${chk.serial_number}` : ''}
                        {chk.expiry ? ` · תוקף ${dots(chk.expiry)}` : ''}
                      </span>
                      <span
                        className={
                          chk.state === 'valid'
                            ? 'text-ok-600'
                            : chk.state === 'expired'
                              ? 'text-fault-600'
                              : 'text-pending-600'
                        }
                      >
                        {chk.state === 'valid' ? 'בתוקף' : chk.state === 'expired' ? 'פג' : 'חסר'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Faults + quality links */}
      {pkg.faults.length > 0 && (
        <Section title={`תקלות (${pkg.faults.length})`} icon="alert">
          <div className="space-y-2">
            {pkg.faults.map((t) => (
              <div key={t.id} className="rounded-lg border border-fault-100 bg-fault-50 px-3 py-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-ink-800">{t.part_name_snapshot}</span>
                  <span className="text-xs text-fault-700">{faultSeverityLabel(t.fault_severity)}</span>
                </div>
                {t.comment && <div className="text-xs text-ink-600">{t.comment}</div>}
              </div>
            ))}
          </div>
          {(pkg.treatment_tasks.length > 0 || pkg.rca_cases.length > 0) && (
            <p className="no-print mt-2 text-xs text-ink-500">
              מקושרים: {pkg.treatment_tasks.length} משימות טיפול · {pkg.rca_cases.length} חקרי תקלה —{' '}
              <Link to="/admin/treatment" className="text-brand-600 underline">
                מרכז הטיפול
              </Link>
            </p>
          )}
        </Section>
      )}

      {/* Audit trail */}
      {pkg.audit_trail.length > 0 && (
        <Section title={`שרשרת ביקורת (${pkg.audit_trail.length})`} icon="history">
          <ul className="space-y-1">
            {pkg.audit_trail.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-ink-100 bg-white px-3 py-1.5 text-xs"
              >
                <span className="text-ink-700">
                  <span className="font-medium">{a.action}</span>
                  {a.field ? ` · ${a.field}` : ''}
                  {a.old_value || a.new_value ? ` · ${a.old_value ?? ''}→${a.new_value ?? ''}` : ''}
                </span>
                <span className="shrink-0 text-ink-400">
                  {a.user_name} · {dots(a.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-center text-xs text-ink-400">
        חבילה נוצרה {dots(pkg.generated_at)} · שוחזרה כולה מנתונים מוקפאים — אין בה שינוי של תוצאה
        היסטורית.
      </p>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className="text-ink-800">{value}</dd>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: Parameters<typeof Icon>[0]['name'];
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-ink-100 bg-ink-50 p-4">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink-700">
        <Icon name={icon} className="h-4 w-4 text-ink-400" /> {title}
      </h3>
      {children}
    </div>
  );
}
