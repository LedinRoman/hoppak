// Run against a served modern build. Profile API requests are blocked.
const assert = require('node:assert/strict');
const playwright = require(process.env.HOP_PLAYWRIGHT || 'playwright-core');
const base = new URL(process.argv[2] || 'http://127.0.0.1:8787/');
const engine = process.env.HOP_BROWSER || 'webkit';

async function main() {
  const browser = await playwright[engine].launch({ executablePath: process.env.HOP_BROWSER_BINARY });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 720 }, locale: 'ru-RU' });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === base.origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
    });
    await page.addInitScript(() => {
      localStorage.setItem('hoppak_tutorial_v1', 'skipped');
      localStorage.setItem('hoppak.language', 'ru');
      const events = new Map();
      window.Telegram = { WebApp: {
        platform: 'macos',
        onEvent(name, handler) {
          if (!events.has(name)) events.set(name, new Set());
          events.get(name).add(handler);
        },
        offEvent(name, handler) { events.get(name)?.delete(handler); },
      } };
      window.fireTelegramEvent = name => events.get(name)?.forEach(handler => handler());
    });
    const nativeDialogs = [];
    const errors = [];
    page.on('dialog', dialog => {
      nativeDialogs.push(dialog.message());
      return dialog.dismiss();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__hoppak?.menuShell?.ready(), null, { timeout: 12000 });
    const dialog = page.locator('#leave-match-dialog');

    async function prompt() {
      await page.evaluate(() => window.__hoppak.tap('pause'));
      assert.deepEqual(nativeDialogs, [], 'Competitive matches must never open a native confirm');
      await dialog.waitFor({ state: 'visible', timeout: 4000 });
    }

    for (const type of ['netDuel', 'netRanked']) {
      await page.evaluate(flag => {
        const game = window.__hoppak;
        game.start('solo', 325, 'city');
        game.getWorld()[flag] = true;
      }, type);
      await prompt();
      const tick = await page.evaluate(() => window.__hoppak.getWorld().tick);
      await page.waitForFunction(previous => window.__hoppak.getWorld().tick > previous + 4, tick);
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => window.__hoppak.getPhase()), 'play');

      await prompt();
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await dialog.waitFor({ state: 'hidden' });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      assert.equal(await page.evaluate(() => window.__hoppak.getPhase()), 'play');

      await prompt();
      await page.evaluate(() => window.fireTelegramEvent('deactivated'));
      await dialog.waitFor({ state: 'hidden' });
      await page.evaluate(() => window.fireTelegramEvent('activated'));
      assert.equal(await page.evaluate(() => window.__hoppak.getPhase()), 'play');

      await prompt();
      await dialog.locator('button[value="leave"]').click();
      await page.waitForFunction(() => window.__hoppak.getPhase() === 'menu');
      await dialog.waitFor({ state: 'hidden' });
    }
    assert.deepEqual(errors, []);
    process.stdout.write('PASS competitive leave dialog and desktop focus changes\n');
  } finally {
    await browser.close();
  }
}

main().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
