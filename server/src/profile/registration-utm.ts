export function registrationUtm(utm: unknown, startParam?: unknown): Record<string, string> | null {
  const tags: Record<string, string> = {};
  const add = (name: string, raw: unknown) => {
    const key = name.toLowerCase();
    if (!/^utm_[a-z0-9_.-]{1,60}$/.test(key) || key in tags ||
        Object.keys(tags).length >= 32 || typeof raw !== 'string') return;
    const value = raw.replace(/\0/g, '').trim();
    if (value) tags[key] = Array.from(value).slice(0, 512).join('');
  };
  if (utm && typeof utm === 'object' && !Array.isArray(utm)) {
    for (const [key, value] of Object.entries(utm)) add(key, value);
  }
  if (typeof startParam === 'string' && startParam.length <= 2048) {
    let query = startParam;
    if (/^[a-z0-9_-]+={0,2}$/i.test(query)) {
      query = Buffer.from(query, 'base64url').toString('utf8');
    }
    for (const [key, value] of new URLSearchParams(query)) add(key, value);
  }
  return Object.keys(tags).length ? tags : null;
}
