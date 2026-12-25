/** קריאה וכתיבה של קובצי Excel ‏(xlsx) ללא ספרייה חיצונית: xlsx הוא ZIP של קובצי XML. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { isISO, toDays, fromDays } from '../domain/dates';

export type Cell = string | number | boolean | null | undefined | { date: string } | { money: number };
export interface Sheet { name: string; rows: Cell[][]; totalRow?: boolean }
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const col = (n: number): string => (n < 26 ? '' : col(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const EPOCH = 25569; // ימים בין 1899-12-30 ל־1970-01-01
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function writeXlsx(sheets: Sheet[]): Uint8Array {
  const used = new Set<string>();
  const names = sheets.map(s => { let n = s.name.replace(/[[\]*?:/\\]/g, ' ').slice(0, 28) || 'גיליון'; while (used.has(n)) n += '_'; used.add(n); return n; });
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, x: string) => { files[p] = strToU8(HEAD + x); };
  put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  put('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  put('xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  put('xl/styles.xml', '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="[$₪-40D]\\ #,##0.00"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF10294F"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6EEF8"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf fontId="2" fillId="3" applyFont="1" applyFill="1"/><xf numFmtId="165" fontId="2" fillId="3" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs></styleSheet>');
  sheets.forEach((s, i) => {
    const width = Math.max(1, ...s.rows.map(r => r.length)), w = Array.from({ length: width }, (_, c) => Math.min(45, Math.max(10, ...s.rows.slice(0, 200).map(r => { const v = r[c]; return v && typeof v === 'object' ? 13 : String(v ?? '').length + 2; }))));
    const body = s.rows.map((r, ri) => {
      const total = !!s.totalRow && ri === s.rows.length - 1 && ri > 0, st = ri === 0 ? 1 : total ? 4 : 0;
      return `<row r="${ri + 1}">${r.map((v, ci) => {
        const ref = `${col(ci)}${ri + 1}`;
        if (v === null || v === undefined || v === '') return st ? `<c r="${ref}" s="${st}"/>` : '';
        if (typeof v === 'object' && 'date' in v) return isISO(v.date) ? `<c r="${ref}" s="2"><v>${toDays(v.date) + EPOCH}</v></c>` : '';
        if (typeof v === 'object') return `<c r="${ref}" s="${total ? 5 : 3}"><v>${v.money}</v></c>`;
        if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}" s="${st}"><v>${v}</v></c>` : '';
        return `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${esc(typeof v === 'boolean' ? (v ? 'כן' : 'לא') : v)}</t></is></c>`;
      }).join('')}</row>`;
    }).join('');
    const ref = `A1:${col(width - 1)}${Math.max(1, s.rows.length - (s.totalRow ? 1 : 0))}`;
    put(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${w.map((x, c) => `<col min="${c + 1}" max="${c + 1}" width="${x}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${s.rows.length > 1 ? `<autoFilter ref="${ref}"/>` : ''}</worksheet>`);
  });
  return zipSync(files);
}

const tag = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))].map(m => ({ a: m[1], x: m[2] ?? '' }));
const attr = (a: string, n: string) => a.match(new RegExp(`(?:^|\\s)${n}="([^"]*)"`))?.[1];
const un = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const text = (xml: string) => tag(xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map(t => un(t.x)).join('');
/** מחזיר את הגיליון הראשון כטבלת טקסט. תאריכים חוזרים כ־ISO. */
export function readXlsx(data: Uint8Array): string[][] {
  let total = 0;
  const z = unzipSync(data, { filter: f => { if (!/\.(xml|rels)$/.test(f.name)) return false; total += f.originalSize; if (total > 200e6) throw new Error('הקובץ גדול מדי'); return true; } }), get = (p: string) => (z[p] ? strFromU8(z[p]) : '');
  const wb = get('xl/workbook.xml'); if (!wb) throw new Error('זה אינו קובץ Excel תקין (xlsx)');
  const rid = attr(tag(wb, 'sheet')[0]?.a ?? '', 'r:id'), target = tag(get('xl/_rels/workbook.xml.rels'), 'Relationship').find(r => attr(r.a, 'Id') === rid), path = target ? attr(target.a, 'Target')!.replace(/^\/?(xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml';
  const shared = tag(get('xl/sharedStrings.xml'), 'si').map(s => text(s.x)), base1904 = /date1904="(1|true)"/.test(wb) ? 1462 : 0;
  const styles = get('xl/styles.xml'), fmts = new Map(tag(styles, 'numFmt').map(f => [attr(f.a, 'numFmtId'), un(attr(f.a, 'formatCode') ?? '')]));
  const isDate = tag(tag(styles, 'cellXfs')[0]?.x ?? '', 'xf').map(x => { const id = +(attr(x.a, 'numFmtId') ?? 0), f = (fmts.get(String(id)) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); return (id >= 14 && id <= 17) || id === 22 || (/[dy]/i.test(f) && !/[#0]/.test(f)); });
  const out: string[][] = [];
  for (const [ri, r] of tag(get(path), 'row').entries()) {
    const row: string[] = [], n = +(attr(r.a, 'r') ?? ri + 1) - 1; if (n > 100_000) break;
    tag(r.x, 'c').forEach((c, ci) => {
      const ref = attr(c.a, 'r')?.match(/^[A-Z]+/)?.[0], i = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : ci; if (i > 500) return;
      const t = attr(c.a, 't'), v = un(tag(c.x, 'v')[0]?.x ?? '');
      row[i] = t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? text(c.x) : t === 'b' ? (v === '1' ? 'כן' : 'לא') : v && !t && isDate[+(attr(c.a, 's') ?? 0)] ? fromDays(Math.floor(+v) - EPOCH + base1904) : v;
    });
    out[n] = Array.from(row, x => (x ?? '').trim());
  }
  return Array.from(out, r => r ?? []);
}
