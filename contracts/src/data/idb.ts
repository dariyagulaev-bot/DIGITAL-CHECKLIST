/** עטיפה מינימלית ל־IndexedDB, עם חלופה בזיכרון כשהדפדפן חוסם אחסון (למשל בתצוגה מוטמעת). */
export interface KV {
  get(store: S, key: string): Promise<any>;
  all(store: S): Promise<[string, any][]>;
  keys(store: S): Promise<string[]>;
  put(store: S, items: [string, any][]): Promise<void>;
  del(store: S, keys: string[]): Promise<void>;
  clear(): Promise<void>;
  persistent: boolean;
}
export type S = 'meta' | 'rows' | 'blobs';
const STORES: S[] = ['meta', 'rows', 'blobs'];
const p = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });

export async function openKV(name: string): Promise<KV> {
  try {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s));
    const db = await p(r);
    return {
      persistent: true,
      get: (s, k) => p(db.transaction(s).objectStore(s).get(k)),
      keys: async s => (await p(db.transaction(s).objectStore(s).getAllKeys())) as string[],
      all: async s => { const o = db.transaction(s).objectStore(s); const [k, v] = await Promise.all([p(o.getAllKeys()), p(o.getAll())]); return k.map((x, i) => [x as string, v[i]]); },
      put: async (s, items) => { const t = db.transaction(s, 'readwrite', { durability: 'strict' }), o = t.objectStore(s); for (const [k, v] of items) o.put(v, k); await done(t); },
      del: async (s, keys) => { const t = db.transaction(s, 'readwrite'), o = t.objectStore(s); keys.forEach(k => o.delete(k)); await done(t); },
      clear: async () => { const t = db.transaction(STORES, 'readwrite'); STORES.forEach(s => t.objectStore(s).clear()); await done(t); },
    };
  } catch (e) { console.warn('IndexedDB unavailable, using memory', e); return memoryKV(); }
}
export function memoryKV(): KV {
  const m = Object.fromEntries(STORES.map(s => [s, new Map<string, any>()])) as Record<S, Map<string, any>>;
  return {
    persistent: false, get: async (s, k) => m[s].get(k), keys: async s => [...m[s].keys()], all: async s => [...m[s].entries()],
    put: async (s, i) => i.forEach(([k, v]) => m[s].set(k, v)), del: async (s, ks) => ks.forEach(k => m[s].delete(k)), clear: async () => STORES.forEach(s => m[s].clear()),
  };
}
