export function registrationStartParams(startParam: unknown): URLSearchParams {
  if (typeof startParam !== 'string' || startParam.length > 2048) return new URLSearchParams();
  const query = /^[a-z0-9_-]+={0,2}$/i.test(startParam)
    ? Buffer.from(startParam, 'base64url').toString('utf8')
    : startParam;
  return new URLSearchParams(query);
}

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
  for (const [key, value] of registrationStartParams(startParam)) add(key, value);
  return Object.keys(tags).length ? tags : null;
}
