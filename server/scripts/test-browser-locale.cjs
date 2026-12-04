/* Run after building the server. */
require('reflect-metadata');
const assert = require('node:assert/strict');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { TranslationsController } = require('../dist/translations.controller');
const { browserLanguageFromCountry } = require('../dist/profile/geo');

class LocaleTestModule {}
Module({ controllers: [TranslationsController] })(LocaleTestModule);

(async () => {
  for (const [country, locale] of [
    ['RU', 'ru'], ['UA', 'uk'], ['KZ', 'kk'], ['BR', 'pt-BR'], ['CO', 'es'],
    ['IR', 'fa'], ['NO', 'nb'], ['ID', 'id'], ['BD', 'bn'], ['PH', 'fil'], ['GE', 'en'], [null, 'en'],
  ]) assert.equal(browserLanguageFromCountry(country), locale);

  const app = await NestFactory.create(LocaleTestModule, { logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    const endpoint = (await app.getUrl()) + '/api/translations';
    for (const [forwarded, locale] of [
      ['46.4.0.1', 'de'], ['200.160.2.3', 'pt-BR'], ['200.160.2.3, 5.255.255.60', 'ru'],
      ['103.4.64.1', 'bn'], ['122.52.0.1', 'fil'],
      [undefined, 'en'],
    ]) {
      const headers = forwarded ? { 'x-forwarded-for': forwarded } : undefined;
      const response = await fetch(endpoint + '?locale=auto', { headers });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.deepEqual(await response.json(), { version: 1, locale });
    }
    const dictionary = await fetch(endpoint + '?locale=de');
    assert.deepEqual(await dictionary.json(), { version: 1, defaultLanguage: 'en', de: {} });
    const filipino = await fetch(endpoint + '?locale=fil');
    assert.deepEqual(await filipino.json(), { version: 1, defaultLanguage: 'en', fil: {} });
    console.log('PASS browser languages by country and uncached detection through the trusted proxy');
  } finally {
    await app.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
