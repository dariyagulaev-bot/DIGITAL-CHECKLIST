import { db, TABLES } from './db';
import { blobToDataUrl, dataUrlToBlob } from '../lib/image';
import { dayKey } from '../lib/dates';
import type { Photo } from './types';

const APP = 'balance';
const VERSION = 1;

export async function exportBackup(): Promise<Blob> {
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    if (t === 'photos') continue;
    data[t] = await db.table(t).toArray();
  }
  // PIN and biometric stay on this device only.
  data.settings = (data.settings as Record<string, unknown>[]).map(({ pinHash: _a, pinSalt: _b, biometricId: _c, ...s }) => s);
  data.foods = (data.foods as { id: string; custom?: boolean; edited?: boolean; favorite?: boolean }[])
    .filter(f => f.custom || f.edited || f.favorite);
  const photos = await db.photos.toArray();
  data.photos = await Promise.all(photos.map(async p => ({ id: p.id, kind: p.kind, date: p.date, data: await blobToDataUrl(p.blob) })));
  const json = JSON.stringify({ app: APP, version: VERSION, exportedAt: new Date().toISOString(), data });
  return new Blob([json], { type: 'application/json' });
}

export function backupFileName() {
  return `balance-backup-${dayKey()}.json`;
}

export async function downloadBackup() {
  const blob = await exportBackup();
  const file = new File([blob], backupFileName(), { type: 'application/json' });
  // On phones, the share sheet lets her save to Files / Drive / WhatsApp to herself.
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: 'גיבוי BALANCE' }); return 'shared'; } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'downloaded';
}

export async function restoreBackup(file: File) {
  const parsed = JSON.parse(await file.text());
  if (parsed?.app !== APP || typeof parsed.data !== 'object') throw new Error('הקובץ אינו גיבוי של BALANCE');
  const data = parsed.data as Record<string, unknown[]>;
  const photos: Photo[] = await Promise.all(((data.photos ?? []) as { id: string; kind: Photo['kind']; date: string; data: string }[])
    .map(async p => ({ id: p.id, kind: p.kind, date: p.date, blob: await dataUrlToBlob(p.data) })));
  const current = await db.settings.get('app');
  await db.transaction('rw', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) {
      if (t === 'foods') { await db.foods.filter(f => !!f.custom).delete(); continue; }
      await db.table(t).clear();
    }
    for (const t of TABLES) {
      if (t === 'photos') { await db.photos.bulkPut(photos); continue; }
      const rows = (data[t] ?? []) as Record<string, unknown>[];
      if (t === 'settings' && current) {
        rows.forEach(r => { r.pinHash = current.pinHash; r.pinSalt = current.pinSalt; r.biometricId = current.biometricId; });
      }
      if (rows.length) await db.table(t).bulkPut(rows);
    }
  });
}

export async function wipeAll() {
  await db.delete();
  localStorage.clear();
}
