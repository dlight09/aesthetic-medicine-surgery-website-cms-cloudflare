export function formatFrenchPunctuation(value: string) {
  return value.replace(/\s+([:;!?»])/g, '\u202F$1');
}

/** Normalize public-facing CMS text without changing stored values or asset identifiers. */
export function normalizePublicDashes<T>(value: T, key = ''): T {
  if (typeof value === 'string') {
    if (/(?:^|_)(?:id|slug|url|uri|src|path|href|key)(?:$|_)/i.test(key) || /(?:Url|Src|Path|Href|Slug|Id)$/.test(key)) return value;
    return value.replace(/—|&mdash;|&#8212;|&#x2014;/gi, '-') as T;
  }
  if (Array.isArray(value)) return value.map((item) => normalizePublicDashes(item, key)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, normalizePublicDashes(child, childKey)])) as T;
  }
  return value;
}
