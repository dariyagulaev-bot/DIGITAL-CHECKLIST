import { createServer, type Server } from 'node:http';
import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { SyncServer, type Change, type ServerStore, type Vault } from './core';

export const PORT = 47615;
const writeSafe = (file: string, text: string) => { const t = `${file}.tmp`, fd = openSync(t, 'w'); writeFileSync(fd, text); fsyncSync(fd); closeSync(fd); renameSync(t, file); };

/** אחסון בקבצים: יומן הוספה בלבד לרשומות (עמיד לקריסה) וקובץ לכל מקטע של מסמך. */
export function fileStore(dir: string): ServerStore {
  const blobs = join(dir, 'blobs'), log = join(dir, 'records.log'), vf = join(dir, 'vault.json');
  mkdirSync(blobs, { recursive: true });
  let vault: Vault | null = existsSync(vf) ? JSON.parse(readFileSync(vf, 'utf8')) : null;
  const data = new Map<string, Change>(); let seq = 0, lines = 0;
  if (existsSync(log)) for (const l of readFileSync(log, 'utf8').split('\n')) { if (!l) continue; try { const c = JSON.parse(l) as Change; data.delete(c.k); data.set(c.k, c); seq = Math.max(seq, c.seq); lines++; } catch { /* שורה אחרונה שנקטעה בקריסה */ } }
  if (existsSync(log)) writeSafe(log, [...data.values()].map(c => JSON.stringify(c)).join('\n') + (data.size ? '\n' : ''));
  const bf = (k: string) => { if (!/^[0-9a-f]+\.\d+\/\d+$/.test(k)) throw new Error('bad blob key'); return join(blobs, k.replace('/', '_')); };
  return {
    vault: async () => vault,
    setVault: async v => { writeSafe(vf, JSON.stringify(v)); vault = v; },
    putIf: async (k, base, d) => { if ((data.get(k)?.seq ?? 0) !== base) return null; const c = { k, seq: seq + 1, d }; appendFileSync(log, JSON.stringify(c) + '\n'); seq++; data.delete(k); data.set(k, c); return seq; },
    // המפה מסודרת תמיד לפי seq, כי כל עדכון מוחק ומוסיף מחדש
    since: async (cur, limit) => { const out: Change[] = []; for (const c of data.values()) if (c.seq > cur) { out.push(c); if (out.length === limit) break; } return out; },
    current: async ks => ks.flatMap(k => data.get(k) ?? []),
    hasBlobs: async ks => ks.map(k => { try { return existsSync(bf(k)); } catch { return false; } }),
    getBlob: async k => { try { return readFileSync(bf(k), 'utf8'); } catch { return null; } },
    putBlob: async (k, d) => writeSafe(bf(k), d),
    delBlobs: async ks => ks.forEach(k => { try { rmSync(bf(k), { force: true }); } catch { /* מפתח לא תקין */ } }),
  };
}
/** מאזין לרשת המקומית. */
export function listen(dir: string, port = PORT, setupCode = '', host = '0.0.0.0'): Promise<{ server: Server; port: number }> {
  const api = new SyncServer(fileStore(dir), setupCode);
  const server = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-mac,x-ts', 'access-control-allow-private-network': 'true', 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    const parts: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > 24e6) req.destroy(); else parts.push(c); });
    req.on('end', () => {
      api.handle({ path: (req.url ?? '').split('?')[0], body: Buffer.concat(parts).toString('utf8'), mac: req.headers['x-mac'] as string, ts: req.headers['x-ts'] as string, ip: req.socket.remoteAddress })
        .then(r => res.writeHead(r.status, cors).end(JSON.stringify(r.body)), e => { console.error(e); res.writeHead(500, cors).end('{"error":"server"}'); });
    });
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, host, () => ok({ server, port: (server.address() as any).port })); });
}
/** כתובות המחשב ברשת הביתית, הסבירות ביותר תחילה */
export function lanAddresses(): string[] {
  const score = (a: string) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  return Object.entries(networkInterfaces()).flatMap(([n, l]) => (/vethernet|virtual|vmware|docker|wsl|loopback/i.test(n) ? [] : l ?? [])).filter(i => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254')).map(i => i.address).sort((a, b) => score(a) - score(b));
}
