/** Speech-to-text in Hebrew (Chrome on Android, Safari on iPhone where supported). */
type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };

export function voiceSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function listen(): Promise<string> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as Record<string, new () => Rec>;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return reject(new Error('הדפדפן הזה לא תומך בהקלטה קולית'));
    const r = new Ctor();
    r.lang = 'he-IL';
    r.interimResults = false;
    r.maxAlternatives = 1;
    let text = '';
    r.onresult = e => { text = e.results[0]?.[0]?.transcript ?? ''; };
    r.onerror = e => reject(new Error(e.error === 'not-allowed' ? 'צריך לאשר גישה למיקרופון' : 'לא הצלחתי לשמוע'));
    r.onend = () => resolve(text.trim());
    r.start();
  });
}

/** "חלב, ביצים ושני לחמים" → [{name:'חלב',qty:1},{name:'ביצים',qty:1},{name:'לחמים',qty:2}] */
export function splitSpoken(text: string): { name: string; qty: number }[] {
  const nums: Record<string, number> = { 'שני': 2, 'שתי': 2, 'שניים': 2, 'שתיים': 2, 'שלושה': 3, 'שלוש': 3, 'ארבעה': 4, 'ארבע': 4, 'חמישה': 5, 'חמש': 5 };
  return text
    .split(/,|\s+ו(?=\S)|\sוגם\s|\n/)
    .map(s => s.trim().replace(/^ו/, ''))
    .filter(Boolean)
    .map(s => {
      const m = /^(\d+|\S+)\s+(.+)$/.exec(s);
      if (m && (nums[m[1]] || /^\d+$/.test(m[1]))) return { name: m[2], qty: nums[m[1]] ?? Number(m[1]) };
      return { name: s, qty: 1 };
    });
}
