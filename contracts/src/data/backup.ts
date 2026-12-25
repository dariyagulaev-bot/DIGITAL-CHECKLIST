import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { openJson, seal, sealJson, uid, utf8, type Account, type Keys } from './crypto';
import { chunksOf, chunkKey, readFile, referencedFiles } from './files';
import type { Row } from './row';
import type { Store } from './store';
import { allSheets } from './reports';
import { writeXlsx } from './xlsx';

/**
 * קובץ גיבוי ‎(.hozit) = ZIP עם: פרטי החשבון (מפתח עטוף בסיסמה), כל הנתונים מוצפנים, וכל המסמכים מוצפנים.
 * בלי הסיסמה או קוד השחזור אי אפשר לקרוא אותו, ולכן מותר לשמור אותו גם בענן או בדוא״ל.
 */
export async function makeBackup(s: Store, account: Account): Promise<Uint8Array> {
  await s.flush();
  const files: Zippable = {
    'backup.json': strToU8(JSON.stringify({ app: 'hozit', v: 1, at: Date.now(), account, rows: s.rows.size })),
    'rows.bin': [await sealJson(s.keys.aes, [...s.rows.values()], 'backup-rows'), { level: 0 }],
  };
  for (const id of referencedFiles(s)) for (let i = 0; i < chunksOf(id); i++) { const k = chunkKey(id, i), b = await s.kv.get('blobs', k); if (b) files[`blobs/${k.replace('/', '_')}`] = [b, { level: 0 }]; }
  return zipSync(files);
}
export interface Backup { at: number; account: Account; count: number; files: Record<string, Uint8Array> }
export function readBackup(data: Uint8Array): Backup {
  let z: Record<string, Uint8Array>; try { z = unzipSync(data); } catch { throw new Error('זה אינו קובץ גיבוי תקין'); }
  if (!z['backup.json'] || !z['rows.bin']) throw new Error('זה אינו קובץ גיבוי של המערכת');
  const m = JSON.parse(strFromU8(z['backup.json'])); if (m.app !== 'hozit' || m.v > 1) throw new Error('הגיבוי נוצר בגרסה חדשה יותר של המערכת');
  return { at: m.at, account: m.account, count: m.rows, files: z };
}
export async function backupRows(b: Backup, keys: Keys): Promise<Row[]> { try { return await openJson(keys.aes, b.files['rows.bin'], 'backup-rows'); } catch { throw new Error('הגיבוי פגום או שייך לחשבון אחר'); } }
export async function restoreBlobs(s: Store, b: Backup, from: Keys) {
  const other = from.sync !== s.keys.sync;
  for (const [name, data] of Object.entries(b.files)) {
    if (!name.startsWith('blobs/')) continue; const k = name.slice(6).replace('_', '/');
    // גיבוי מחשבון אחר: מפענחים במפתח הישן ומצפינים בחדש
    await s.kv.put('blobs', [[k, other ? await seal(s.keys.aes, new Uint8Array(await (await import('./crypto')).open(from.aes, data, k)), k) : data]]);
  }
}
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f\u2066-\u2069]/g, ' ').trim().slice(0, 80) || 'ללא שם';
/** ייצוא מלא וקריא (לא מוצפן): Excel, JSON וכל המסמכים בתיקיות לפי עובד. */
export async function exportAll(s: Store): Promise<Uint8Array> {
  const out: Zippable = { 'נתונים.xlsx': writeXlsx(allSheets(s)), 'נתונים.json': utf8(JSON.stringify(Object.fromEntries((['company', 'person', 'contract', 'category', 'charge', 'payment', 'doc', 'task', 'note', 'reminder', 'scenario', 'fieldDef', 'log'] as const).map(t => [t, s.list(t)])), null, 1)) };
  for (const d of s.list('doc')) { const b = await readFile(s, d.fileId); if (!b) continue; const dir = `מסמכים/${safe(s.get('person', d.personId)?.name ?? s.get('company', d.companyId)?.name ?? 'כללי')}`; let p = `${dir}/${safe(d.name)}`; if (out[p]) p = `${dir}/${uid().slice(0, 4)} ${safe(d.name)}`; out[p] = [b, { level: 0 }]; }
  return zipSync(out);
}
