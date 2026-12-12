'use strict';

// Run against a staging build in game/site, or set HOP_TEST_URL to a deployed build.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('../../tools/profile-mock');
const puppeteer = require(process.env.HOP_PUPPETEER || '/tmp/pp/node_modules/puppeteer-core');

const options = { timeout: 8000 };
const slime = 'art64/mobs-staging/slime.png';
const trash = 'art64/mobs-staging/trash.png';
const unrelated = new Set(['backgrounds/space-ascent.webp', 'art64/abilities-staging/robot-overload-transform.png']);

async function open(browser, target, delayed, returning = false) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const requests = new Set();
  const waiting = new Map();
  const errors = [];
  const url = new URL(target);
  const directory = new URL('.', url).pathname;
  if (returning) await page.evaluateOnNewDocument(() => localStorage.setItem('hoppak_tutorial_v1', 'completed'));
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const address = new URL(request.url());
    if (address.origin !== url.origin) {
      const action = address.protocol === 'data:' ? request.continue() : request.abort();
      return void action.catch(() => {});
    }
    if (address.pathname.startsWith('/api/')) {
      return void request.respond({ status: 401, contentType: 'application/json', body: '{}' }).catch(() => {});
    }
    const asset = address.pathname.slice(directory.length);
    requests.add(asset);
    if (delayed.has(asset)) waiting.set(asset, request);
    else void request.continue().catch(() => {});
  });
  await page.goto(url.href, { ...options, waitUntil: 'domcontentloaded' });
  return { context, page, requests, waiting, errors };
}

async function visible(page, view) {
  await page.waitForFunction(view => window.__hoppak?.menuShell.screen() === view &&
    !document.querySelector('#game-loading')?.hasAttribute('data-active'), options, view);
}

async function release(page, waiting, asset) {
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/' + asset), options);
  await waiting.get(asset).continue();
  assert.ok((await loaded).ok(), asset + ' did not load');
}

async function run() {
  const target = process.env.HOP_TEST_URL;
  const server = target ? null : createServer();
  if (server) {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
  }
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.HOP_TEST_CHROME || '/usr/bin/google-chrome',
      headless: true,
    });
    const url = target || 'http://127.0.0.1:' + server.address().port + '/';
    const first = await open(browser, url, new Set([slime, ...unrelated]));
    if (!first.waiting.has(slime)) {
      await first.page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/' + slime), options);
    }
    assert.ok(first.waiting.has(slime), 'Tutorial did not request the slime');
    assert.equal(await first.page.evaluate(() => window.__hoppak.getPhase()), 'menu', 'Tutorial started before the slime loaded');
    assert.ok(await first.page.$('#game-loading[data-active]'), 'Tutorial loader disappeared before the slime loaded');
    assert.ok([...unrelated].every(asset => !first.requests.has(asset)), 'Tutorial requested unrelated artwork');
    await release(first.page, first.waiting, slime);
    await visible(first.page, 'play');
    assert.equal(await first.page.evaluate(() => window.__hoppak.getWorld().training), true);
    await first.page.evaluate(() => window.__hoppak.tap('tutorial:exit'));
    await visible(first.page, 'menu');
    assert.deepEqual(first.errors, []);
    await first.context.close();

    const returning = await open(browser, url, new Set([trash, ...unrelated]), true);
    await visible(returning.page, 'menu');
    await returning.page.click('#start-screen [data-screen="play"]');
    await returning.page.click('#start-screen [data-screen="campaign"]');
    await returning.page.click('[data-screen="campaign-start"][data-map="city"]');
    await returning.page.waitForFunction(() => window.__hoppak.menuShell.preparingRun(), options);
    if (!returning.waiting.has(trash)) {
      await returning.page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/' + trash), options);
    }
    assert.ok(returning.waiting.has(trash), 'City did not prepare its monster artwork');
    assert.ok([...unrelated].every(asset => !returning.requests.has(asset)), 'City requested unrelated artwork');
    await release(returning.page, returning.waiting, trash);
    await visible(returning.page, 'play');
    const world = await returning.page.evaluate(() => {
      const { map, training } = window.__hoppak.getWorld();
      return { map, training };
    });
    assert.deepEqual(world, { map: 'city', training: false });
    assert.deepEqual(returning.errors, []);
    console.log('PASS: cold tutorial, exit, returning menu and City start with delayed artwork');
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
