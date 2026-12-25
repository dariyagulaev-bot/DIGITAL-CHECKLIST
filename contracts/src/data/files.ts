import { open, seal, uid } from './crypto';
import type { Store } from './store';

/** קבצים נשמרים מוצפנים במקטעים. המזהה כולל את מספר המקטעים: "<id>.<count>". */
export const CHUNK = 384 * 1024;
export const MAX_FILE = 40 * 1024 * 1024;
export const chunksOf = (fileId: string) => +(fileId.split('.')[1] ?? 0);
export const chunkKey = (fileId: string, i: number) => `${fileId}/${i}`;

export async function saveFile(s: Store, data: Uint8Array): Promise<string> {
  if (data.length > MAX_FILE) throw new Error('הקובץ גדול מ־40MB');
  if (!data.length) throw new Error('הקובץ ריק');
  const n = Math.ceil(data.length / CHUNK), id = `${uid()}.${n}`;
  for (let i = 0; i < n; i++) await s.kv.put('blobs', [[chunkKey(id, i), await seal(s.keys.aes, data.subarray(i * CHUNK, (i + 1) * CHUNK), chunkKey(id, i))]]);
  return id;
}
export async function readFile(s: Store, id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const parts: Uint8Array[] = [];
  for (let i = 0; i < chunksOf(id); i++) { const b = await s.kv.get('blobs', chunkKey(id, i)); if (!b) return null; parts.push(await open(s.keys.aes, b, chunkKey(id, i))); }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const dropFile = (s: Store, id: string) => s.kv.del('blobs', Array.from({ length: chunksOf(id) }, (_, i) => chunkKey(id, i)));
/** כל הקבצים שהנתונים מפנים אליהם כרגע */
export function referencedFiles(s: Store): string[] {
  const ids = new Set<string>();
  const add = (v: any) => { if (typeof v === 'string' && /^[0-9a-f]+\.\d+$/.test(v)) ids.add(v); };
  s.list('doc').forEach(d => add(d.fileId)); s.list('company').forEach(c => add(c.logo)); s.list('person').forEach(p => add(p.photo)); s.list('settings').forEach(x => add(x.logo));
  return [...ids];
}
