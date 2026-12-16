export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try { return crypto.randomUUID(); } catch { /* insecure context */ }
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
