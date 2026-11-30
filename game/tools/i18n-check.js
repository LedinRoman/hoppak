const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
const errors = [];
const usedKeys = new Set();
for (const name of readdirSync(join(root, 'src')).filter(name => /\.tsx?$/.test(name))) {
  const source = readFileSync(join(root, 'src', name), 'utf8');
  for (const match of source.matchAll(/\bt\(\s*(['"])([a-z0-9_.]+)\1\s*[,)]/g)) usedKeys.add(match[2]);
}
const read = name => JSON.parse(readFileSync(join(root, 'i18n', name + '.json'), 'utf8'));
const reference = read('en');
const locales = Object.keys(read('locales'));
const placeholders = value => [...new Set([...value.matchAll(/\{([a-z][a-z0-9_]*)\}/gi)].map(match => match[1]))].sort().join(',');
for (const key of usedKeys) if (!Object.hasOwn(reference, key)) errors.push('en: missing ' + key);
for (const locale of locales) {
  const dictionary = read(locale);
  const forms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  for (const [key, original] of Object.entries(reference)) {
    const message = dictionary[key];
    const values = typeof original === 'string' ? [message] : forms.map(form => message?.[form]);
    const expected = placeholders(typeof original === 'string' ? original : original.other);
    if (typeof original !== typeof message || (typeof message === 'object' && (!message || Object.keys(message).length !== forms.length))) {
      errors.push(locale + ': invalid shape for ' + key);
    }
    for (const value of values) {
      if (typeof value !== 'string' || !value.trim() || [...value].length > 300 || placeholders(value) !== expected) {
        errors.push(locale + ': invalid text or placeholders for ' + key);
        break;
      }
    }
  }
  for (const key of Object.keys(dictionary)) if (!Object.hasOwn(reference, key)) errors.push(locale + ': unexpected key ' + key);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`${Object.keys(reference).length} keys and matching placeholders in ${locales.length} game locales`);
}
