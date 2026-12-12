import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getStoredTheme, setStoredTheme, type Theme } from '@/theme';
import { getStoredZoom, setStoredZoom, stepZoom, canZoom } from '@/services/zoom';
import { useAuth } from '@/context/AuthContext';
import { useNavGuard } from '@/context/NavGuardContext';
import { useFullscreen } from '@/services/fullscreen';
import { roleLabel } from '@/exports/labels';
import { Icon } from './Icon';
import { VeroLogo } from './VeroLogo';
import { GlobalNav } from './GlobalNav';
import { buildCrumbs } from './breadcrumbs';
import { CertRenewalAlert } from './CertRenewalAlert';

/** Official emblem — a crisp white tile with the inspection glyph in navy. */
export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded bg-white text-navy-800"
      style={{ width: size, height: size }}
    >
      <Icon name="clipboard-check" size={size * 0.62} />
    </span>
  );
}

/** Light/Dark toggle — persists per user, offline. Inline SVG (no emoji). */
export function ThemeToggle({ dark = false }: { dark?: boolean }) {
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme());
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setStoredTheme(next);
    setTheme(next);
  };
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? 'מעבר למצב בהיר' : 'מעבר למצב כהה'}
      title={isDark ? 'מצב בהיר' : 'מצב כהה'}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
        dark ? 'text-navy-100 hover:bg-white/10 hover:text-white' : 'text-ink-500 hover:bg-slate-100 hover:text-ink-800'
      }`}
    >
      {isDark ? (
        /* sun → switch to light */
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        /* moon → switch to dark */
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
        </svg>
      )}
    </button>
  );
}

/** Accessibility display-size control — shrink / enlarge the whole UI (CSS zoom),
 *  persisted per device. On a tablet the viewport also allows pinch-to-zoom to
 *  magnify a specific area. */
export function ZoomControl({ dark = false }: { dark?: boolean }) {
  const [zoom, setZoom] = useState<number>(() => getStoredZoom());
  const change = (dir: -1 | 1) => {
    const next = stepZoom(zoom, dir);
    if (next === zoom) return;
    setStoredZoom(next);
    setZoom(next);
  };
  const btn = `inline-flex h-9 w-8 items-center justify-center transition-colors disabled:opacity-40 ${
    dark ? 'text-navy-100 hover:bg-white/10 hover:text-white' : 'text-ink-500 hover:bg-slate-100 hover:text-ink-800'
  }`;
  return (
    <div
      role="group"
      aria-label="גודל תצוגה"
      className={`inline-flex items-center overflow-hidden rounded-md ${dark ? 'ring-1 ring-white/15' : 'ring-1 ring-slate-200'}`}
    >
      <button type="button" onClick={() => change(-1)} disabled={!canZoom(zoom, -1)} aria-label="הקטן תצוגה" title="הקטן תצוגה" className={btn}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14" /></svg>
      </button>
      <span className={`min-w-[40px] select-none text-center text-[11.5px] font-bold tabular-nums ${dark ? 'text-navy-100' : 'text-ink-600'}`} title="גודל תצוגה נוכחי">
        {zoom}%
      </span>
      <button type="button" onClick={() => change(1)} disabled={!canZoom(zoom, 1)} aria-label="הגדל תצוגה" title="הגדל תצוגה" className={btn}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  );
}

/** Fullscreen toggle — hides the browser chrome (address bar/tabs) for an
 * immersive, kiosk-like view. Also reachable by double-clicking the page. */
export function FullscreenToggle({ dark = false }: { dark?: boolean }) {
  const { isFs, supported, toggle } = useFullscreen();
  if (!supported) return null;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isFs ? 'יציאה ממסך מלא' : 'מסך מלא'}
      title={isFs ? 'יציאה ממסך מלא' : 'מסך מלא (או לחיצה כפולה על המסך)'}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
        dark ? 'text-navy-100 hover:bg-white/10 hover:text-white' : 'text-ink-500 hover:bg-slate-100 hover:text-ink-800'
      }`}
    >
      <Icon name={isFs ? 'minimize' : 'expand'} size={18} />
    </button>
  );
}

/** Back control — steps back one screen (never logs out), via the nav guard. */
export function BackButton({ className = '' }: { className?: string }) {
  const { attemptBack } = useNavGuard();
  return (
    <button
      type="button"
      onClick={attemptBack}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[13.5px] font-semibold text-ink-600 transition-colors hover:bg-slate-100 hover:text-ink-800 ${className}`}
    >
      <Icon name="back" size={17} />
      חזרה
    </button>
  );
}

function Breadcrumbs({ pathname }: { pathname: string }) {
  const crumbs = buildCrumbs(pathname);
  return (
    <nav aria-label="breadcrumb" className="flex items-center gap-1.5 text-[13px]">
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <span key={i} className="flex items-center gap-1.5">
            {c.to && !last ? (
              <Link to={c.to} className="font-medium text-ink-500 hover:text-brand-600">
                {c.label}
              </Link>
            ) : (
              <span className={last ? 'font-bold text-ink-800' : 'text-ink-500'}>{c.label}</span>
            )}
            {!last && <Icon name="chevron-start" size={13} className="text-ink-300" />}
          </span>
        );
      })}
    </nav>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isHome = location.pathname === '/';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="flex min-h-full flex-col">
      {/* Official navy header */}
      <header className="no-print sticky top-0 z-30 bg-navy-900 pt-[env(safe-area-inset-top)] text-white shadow-header">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-1.5">
            {user && <GlobalNav />}
            <Link to="/" className="flex items-center" aria-label="VERO — דף הבית">
              <VeroLogo variant="compact" tone="dark" />
            </Link>
          </div>

          {user && (
            <div className="flex items-center gap-2 sm:gap-3">
              <ZoomControl dark />
              <FullscreenToggle dark />
              <ThemeToggle dark />
              <span className="hidden h-6 w-px bg-white/15 sm:block" />
              <div className="hidden text-left leading-tight sm:block">
                <div className="text-[13.5px] font-semibold text-white">{user.full_name}</div>
                <div className="text-[11px] text-navy-200">
                  {user.roles.map(roleLabel).join(' · ')}
                </div>
              </div>
              <span className="hidden h-6 w-px bg-white/15 sm:block" />
              <button
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13.5px] font-semibold text-navy-100 transition-colors hover:bg-white/10 hover:text-white"
                onClick={handleLogout}
              >
                <Icon name="logout" size={17} />
                יציאה
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Sub-bar: back + breadcrumbs (internal screens only) */}
      {!isHome && (
        <div className="no-print border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-11 max-w-6xl items-center gap-3 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <BackButton className="shrink-0" />
            <span className="h-4 w-px shrink-0 bg-slate-200" />
            <div className="shrink-0">
              <Breadcrumbs pathname={location.pathname} />
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {children}
      </main>

      {/* Consolidated certification-renewal popup (once per session after login) */}
      {user && <CertRenewalAlert />}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-extrabold text-ink-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[14px] text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
