'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const directory = join(__dirname, '..', 'i18n');
const read = locale => JSON.parse(readFileSync(join(directory, locale + '.json'), 'utf8'));
const english = read('en');
const locales = Object.keys(read('locales'));
const keys = Object.keys(english).filter(key => key.startsWith('shop.') || key.startsWith('settings.'));
const placeholders = message => [...new Set(message.match(/\{\w+\}/g))].sort();

for (const locale of locales) {
  const catalog = read(locale);
  for (const key of keys) {
    const message = catalog[key];
    assert.equal(typeof message, 'string', locale + ': ' + key);
    assert.ok(message.trim(), locale + ': ' + key);
    assert.deepEqual(placeholders(message), placeholders(english[key]), locale + ': ' + key);
  }
}

console.log(`PASS shop and settings translations in ${locales.length} locales`);
