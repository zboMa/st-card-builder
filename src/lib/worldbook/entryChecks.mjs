/** Only enabled entries scanned by keywords depend on primary keys. */
export function needsKeys(entry) {
  if (!entry || entry.enabled === false || entry.strategy === 'constant' || (!entry.strategy && entry.constant)) return false;
  if (entry.strategy === 'vectorized') return false;
  return !Array.isArray(entry.keys) || !entry.keys.some(k => String(k ?? '').trim());
}
