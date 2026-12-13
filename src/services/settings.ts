import { db } from '@/data/db';
import type { CalibrationPolicy, FaultSeverity, RepeatFaultRule } from '@/types';
import { defaultRepeatFaultRule } from '@/types';

/**
 * Settings service. Key/value store for configurable options
 * (e.g. approval policy, auto-logout timeout). No hard-coded passwords here.
 */
export const SettingKeys = {
  APPROVAL_MODE: 'approval_mode', // 'personal_accounts' (default) | 'shared_password'
  APPROVER_SHARED_HASH: 'approver_shared_password_hash', // only if shared mode is chosen
  ADMIN_AUTOLOGOUT_MIN: 'admin_autologout_minutes',
  ORG_NAME: 'org_name',
  CERT_VALIDITY_MONTHS: 'cert_validity_months', // default certification validity
  MEASURE_DURATION_DEFAULTS: 'measure_duration_defaults', // JSON {sysId|rankId: minutes}
  CALIBRATION_POLICY: 'calibration_policy', // 'warn' (default) | 'block'
  // §15: optionally require a certifier to be certified themselves (effectively
  // active) for the (system, rank) before they may certify someone in it.
  CERTIFIER_REQUIRE_OWN_COMPETENCY: 'certifier_require_own_competency', // '1' | '0' (default off)
  // ---- Quality layer (Phase 0 foundations; no UI yet) --------------------
  // Trend detection on measurements. OFF by default so nothing changes until an
  // admin opts in. A per-"measurement type" override map lets specific types be
  // toggled independently; the type key is the measurement's stable identifier
  // resolved by the trend service (added in a later phase).
  TREND_DETECTION_ENABLED: 'trend_detection_enabled', // '1' | '0' (default '0')
  TREND_DETECTION_OVERRIDES: 'trend_detection_overrides', // JSON {typeKey: boolean}
  // Repeat-fault rule (JSON of RepeatFaultRule). Absent = VERO default.
  REPEAT_FAULT_RULE: 'repeat_fault_rule',
  // Which fault severities require a root-cause investigation (JSON FaultSeverity[]).
  // Absent = VERO default (disabling faults only).
  RCA_REQUIRED_SEVERITIES: 'rca_required_severities',
} as const;

export async function getSetting(key: string): Promise<string | null> {
  const row = await db.settings.get(key);
  return row ? row.value : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.settings.put({ key, value });
}

export async function getApprovalMode(): Promise<'personal_accounts' | 'shared_password'> {
  const v = await getSetting(SettingKeys.APPROVAL_MODE);
  return v === 'shared_password' ? 'shared_password' : 'personal_accounts';
}

export async function getAdminAutoLogoutMinutes(): Promise<number> {
  const v = await getSetting(SettingKeys.ADMIN_AUTOLOGOUT_MIN);
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 10; // default 10 minutes
}

/** Admin-configured default certification validity, in months (default 12). */
export async function getCertValidityMonths(): Promise<number> {
  const v = await getSetting(SettingKeys.CERT_VALIDITY_MONTHS);
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 12;
}

export async function setCertValidityMonths(months: number): Promise<void> {
  await setSetting(SettingKeys.CERT_VALIDITY_MONTHS, String(Math.max(1, Math.round(months))));
}

/** §15: must a certifier be certified themselves for the (system, rank)? default false. */
export async function getCertifierRequireOwnCompetency(): Promise<boolean> {
  return (await getSetting(SettingKeys.CERTIFIER_REQUIRE_OWN_COMPETENCY)) === '1';
}

export async function setCertifierRequireOwnCompetency(on: boolean): Promise<void> {
  await setSetting(SettingKeys.CERTIFIER_REQUIRE_OWN_COMPETENCY, on ? '1' : '0');
}

/**
 * Behaviour when a required-calibration item has an EXPIRED calibration as of the
 * בד״ח date: 'warn' (default) shows a clear warning to the performer & approver
 * but allows the work; 'block' additionally prevents submitting the בד״ח for
 * approval while an expired-calibration item is present.
 */
export async function getCalibrationPolicy(): Promise<CalibrationPolicy> {
  const v = await getSetting(SettingKeys.CALIBRATION_POLICY);
  return v === 'block' ? 'block' : 'warn';
}
export async function setCalibrationPolicy(policy: CalibrationPolicy): Promise<void> {
  await setSetting(SettingKeys.CALIBRATION_POLICY, policy === 'block' ? 'block' : 'warn');
}

const durKey = (systemId: string | null, rankId: string | null) => `${systemId ?? ''}|${rankId ?? ''}`;

/** The admin-set default minimum measurement duration (minutes) for a
 *  (system, rank), or null when none is configured. */
export async function getMeasureDurationDefault(
  systemId: string | null,
  rankId: string | null
): Promise<number | null> {
  const raw = await getSetting(SettingKeys.MEASURE_DURATION_DEFAULTS);
  if (!raw) return null;
  try {
    const map = JSON.parse(raw) as Record<string, number>;
    const v = map[durKey(systemId, rankId)];
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** All configured defaults as a map (for the admin editor). */
export async function getMeasureDurationDefaults(): Promise<Record<string, number>> {
  const raw = await getSetting(SettingKeys.MEASURE_DURATION_DEFAULTS);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

export async function setMeasureDurationDefault(
  systemId: string | null,
  rankId: string | null,
  minutes: number | null
): Promise<void> {
  const map = await getMeasureDurationDefaults();
  const k = durKey(systemId, rankId);
  if (minutes && minutes > 0) map[k] = Math.round(minutes);
  else delete map[k];
  await setSetting(SettingKeys.MEASURE_DURATION_DEFAULTS, JSON.stringify(map));
}

// ---- Quality layer (Phase 0): trend detection + repeat-fault rule ---------
// Pure settings access with safe defaults. No behavior changes until an admin
// opts in; these are read by the (later) trend/repeat services, never by the
// execution/approval pipeline.

/** Global trend-detection switch (default OFF — nothing changes until enabled). */
export async function getTrendDetectionEnabled(): Promise<boolean> {
  return (await getSetting(SettingKeys.TREND_DETECTION_ENABLED)) === '1';
}

export async function setTrendDetectionEnabled(on: boolean): Promise<void> {
  await setSetting(SettingKeys.TREND_DETECTION_ENABLED, on ? '1' : '0');
}

/** Per-measurement-type overrides ({typeKey: boolean}); absent key = use global. */
export async function getTrendDetectionOverrides(): Promise<Record<string, boolean>> {
  const raw = await getSetting(SettingKeys.TREND_DETECTION_OVERRIDES);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

export async function setTrendDetectionOverride(typeKey: string, on: boolean | null): Promise<void> {
  const map = await getTrendDetectionOverrides();
  if (on === null) delete map[typeKey];
  else map[typeKey] = on;
  await setSetting(SettingKeys.TREND_DETECTION_OVERRIDES, JSON.stringify(map));
}

/** Resolve the effective trend setting for a measurement type (override ?? global). */
export async function isTrendEnabledFor(typeKey: string): Promise<boolean> {
  const overrides = await getTrendDetectionOverrides();
  if (Object.prototype.hasOwnProperty.call(overrides, typeKey)) return overrides[typeKey];
  return getTrendDetectionEnabled();
}

/** The admin-configured repeat-fault rule, or the VERO default when unset/invalid. */
export async function getRepeatFaultRule(): Promise<RepeatFaultRule> {
  const raw = await getSetting(SettingKeys.REPEAT_FAULT_RULE);
  if (!raw) return defaultRepeatFaultRule();
  try {
    const r = JSON.parse(raw) as Partial<RepeatFaultRule>;
    if (
      (r.mode === 'count_in_window' || r.mode === 'count_in_last_n') &&
      typeof r.threshold === 'number' &&
      r.threshold > 0
    ) {
      return {
        mode: r.mode,
        threshold: Math.round(r.threshold),
        window_months: r.window_months && r.window_months > 0 ? Math.round(r.window_months) : undefined,
        last_n: r.last_n && r.last_n > 0 ? Math.round(r.last_n) : undefined,
      };
    }
  } catch {
    /* fall through to default */
  }
  return defaultRepeatFaultRule();
}

export async function setRepeatFaultRule(rule: RepeatFaultRule): Promise<void> {
  await setSetting(SettingKeys.REPEAT_FAULT_RULE, JSON.stringify(rule));
}

// ---- Quality layer (Phase 3): which severities require an RCA -------------
const ALL_SEVERITIES: FaultSeverity[] = ['light', 'medium', 'severe'];

/** Fault severities that require a root-cause investigation. Default: disabling
 *  (severe) faults only. */
export async function getRcaRequiredSeverities(): Promise<FaultSeverity[]> {
  const raw = await getSetting(SettingKeys.RCA_REQUIRED_SEVERITIES);
  if (!raw) return ['severe'];
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      const clean = arr.filter((s): s is FaultSeverity => ALL_SEVERITIES.includes(s));
      return clean;
    }
  } catch {
    /* fall through */
  }
  return ['severe'];
}

export async function setRcaRequiredSeverities(severities: FaultSeverity[]): Promise<void> {
  const clean = severities.filter((s) => ALL_SEVERITIES.includes(s));
  await setSetting(SettingKeys.RCA_REQUIRED_SEVERITIES, JSON.stringify(clean));
}

/** Does a fault of this severity require an RCA per the admin configuration? */
export async function rcaRequiredFor(severity: FaultSeverity | undefined): Promise<boolean> {
  if (!severity) return false;
  return (await getRcaRequiredSeverities()).includes(severity);
}
