// Exercise real dynamic scripts in a disposable offline profile. A temporary
// manifest pre-grants just the fixture origins in place of a native Chrome prompt.
const { chromium } = require('playwright');
const { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

module.exports = async (check) => {
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'unreel-sites-')));
  const ext = path.join(temp, 'extension');
  const origin =
    'chrome-extension://' +
    createHash('sha256')
      .update(ext, process.platform === 'win32' ? 'utf16le' : 'utf8')
      .digest('hex')
      .slice(0, 32)
      .replace(/./g, (d) => String.fromCharCode(97 + parseInt(d, 16)));
  const hosts = ['*://*.reddit.com/*', '*://*.x.com/*', '*://example.org/*', '*://www.example.org/*'];
  let ctx;
  try {
    cpSync(path.resolve(__dirname, '../extension'), ext, { recursive: true });
    const manifest = { ...require('../extension/manifest.json'), host_permissions: hosts };
    writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
    ctx = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      serviceWorkers: 'block',
      args: [
        '--disable-extensions-except=' + ext,
        '--load-extension=' + ext,
        '--disable-background-networking',
        '--no-first-run',
        '--no-default-browser-check',
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
    });
    ctx.setDefaultTimeout(3500);
    await ctx.route(/^https?:/, (route) => {
      const host = new URL(route.request().url()).hostname;
      let feed = '<div id="items">Custom content</div>';
      if (host.endsWith('reddit.com'))
        feed = '<shreddit-feed><shreddit-post id="items">Post</shreddit-post></shreddit-feed>';
      if (host.endsWith('x.com'))
        feed =
          '<div data-testid="primaryColumn"><article id="items" data-testid="tweet">Tweet</article></div>';
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><nav>Menu</nav><main>' + feed + '</main>',
      });
    });
    const open = async (url) => {
      const tab = await ctx.newPage();
      tab.on('pageerror', (e) => check(false, 'no script errors on ' + url, String(e)));
      await tab.goto(url);
      return tab;
    };
    const p = await open(origin + '/options.html#settings');
    const popup = await open(origin + '/popup.html');
    const reddit = await open('https://www.reddit.com/');
    const x = await open('https://x.com/home');
    const website = await open('https://example.org/a');
    const tabs = [reddit, x, website];
    const customRow = (site) => p.locator('#websites [data-site="' + site + '"]');
    const address = p.locator('#website');
    const save = p.locator('#save');
    const checkmark = p.locator('#saved svg[aria-hidden=true]');
    const saveOk = async () => {
      await save.click();
      await checkmark.waitFor();
    };
    const read = () => p.evaluate(() => chrome.storage.local.get(null));
    const registered = () => p.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    const display = async (tab, blocked) => {
      await tab.locator('#items').waitFor({ state: blocked ? 'hidden' : 'visible' });
      check(
        (await tab.locator('#unreel-blocked').count()) === Number(blocked),
        tab.url() + (blocked ? ' is blocked with one notice' : ' is accessible'),
      );
    };
    const go = async (tab, path, blocked) => {
      await tab.evaluate((path) => history.pushState({}, '', path), path);
      await display(tab, blocked);
    };

    // Leave registration, open-tab script injection and storage untouched.
    // Only simulate the prompt decision and removal of the pre-granted hosts.
    const mockPrompt = () =>
      p.evaluate(() => {
        window.prompts = [];
        window.removed = [];
        const request = chrome.permissions.request.bind(chrome.permissions);
        chrome.permissions.request = (args) => {
          prompts.push(args.origins);
          return !sessionStorage.accept && prompts.length === 1 ? Promise.resolve(false) : request(args);
        };
        chrome.permissions.remove = async (args) => {
          removed.push(args.origins);
          return true;
        };
      });
    await mockPrompt();
    for (const tab of tabs) await display(tab, false);
    for (const invalid of [
      '*.example.org',
      'https://user@example.org',
      'no spaces',
      'instagram.com',
      'javascript:alert(1)',
      'm.linkedin.com',
      'localhost',
      '127.0.0.1',
    ]) {
      await address.fill(invalid);
      await p.locator('#add').click();
      check(await address.evaluate((input) => !input.validity.valid), 'rejects ' + invalid);
    }
    for (const [site, domain] of [
      ['reddit', 'www.reddit.com'],
      ['x', 'x.com'],
    ]) {
      await address.fill(domain);
      await p.locator('#add').click();
      const item = customRow(site);
      await item.waitFor();
      check(
        (await item.locator('.site-name').innerText()).trim() === site + '.com' &&
          (await item.locator('#limit-' + site).isEnabled()) &&
          (await item.locator('.remove').isVisible()),
        domain + ' is staged as an editable, removable custom website',
      );
    }
    await address.fill('https://www.Example.org/read?id=7');
    await p.locator('#website-limit').fill('2');
    await p.locator('#add').click();
    const row = customRow('example.org');
    await row.waitFor();
    for (const duplicate of ['example.org', 'reddit.com', 'www.x.com']) {
      await address.fill(duplicate);
      await p.locator('#add').click();
      check(await address.evaluate((input) => !input.validity.valid), 'rejects duplicate ' + duplicate);
    }
    await address.clear();
    await p.locator('#limit-x').fill('0');
    await p.locator('#limit-reddit').fill('4');
    check(
      !(await read()).dailyLimits &&
        !(await registered()).length &&
        !(await p.evaluate(() => prompts.length)),
      'adding sites stages choices without requesting access',
    );
    await save.click();
    const warning = p.locator('#saved span').filter({ hasText: /declined/ });
    await warning.waitFor();
    check(
      (await checkmark.isHidden()) && (await warning.boundingBox()).width > 1,
      'declining access shows a readable warning without a success checkmark',
    );
    check(
      !(await read()).dailyLimits && !(await registered()).length,
      'declining leaves prior settings intact',
    );
    const requested = await p.evaluate(() => prompts[0]);
    check(requested.sort().join() === hosts.sort().join(), 'access request names only selected hosts');
    await saveOk();
    const { dailyLimits } = await read();
    check(
      dailyLimits.reddit === 4 &&
        dailyLimits.x === 0 &&
        !('reddit.com' in dailyLimits) &&
        !('x.com' in dailyLimits),
      'custom feed domains use the existing Reddit and X storage keys',
    );
    for (const tab of tabs) await display(tab, true);
    check(
      (await reddit.locator('nav').isVisible()) && (await x.locator('nav').isVisible()),
      'feed blockers leave site navigation visible',
    );
    const [script] = await registered();
    check(
      script.persistAcrossSessions &&
        script.runAt === 'document_start' &&
        script.matches.sort().join() === hosts.sort().join(),
      'browser persists exactly the opted-in sites',
    );
    // The page and extension have separate JS worlds. Play real muted local
    // streams and inspect their shared playback state, including a control.
    const [feedPaused, menuPaused] = await x.evaluate(async () => {
      const videos = ['#items', 'nav'].map((selector) => {
        const video = document.createElement('video');
        const canvas = document.createElement('canvas');
        document.querySelector(selector).append(video);
        video.muted = true;
        video.srcObject = canvas.captureStream();
        video.play().catch(() => {});
        canvas.getContext('2d').fillRect(0, 0, 10, 10);
        return video;
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      const paused = videos.map((video) => video.paused);
      videos.forEach((video) => video.remove());
      return paused;
    });
    check(feedPaused && !menuPaused, 'only media in the blocked feed is paused');
    await go(reddit, '/r/example/comments/abc/title/', false);
    await go(reddit, '/r/example/new/', true);
    await go(x, '/messages', false);
    await go(x, '/explore', true);
    await go(x, '/abc/status/123', false);
    await go(x, '/home', true);
    await website.goto('https://www.example.org/b');
    await display(website, true);
    await reddit.reload();
    await display(reddit, true);
    await p.evaluate(() => {
      sessionStorage.accept = 'yes';
    });
    await p.reload();
    await mockPrompt();
    await row.waitFor();
    check(
      (await customRow('x').locator('#limit-x').inputValue()) === '0' &&
        (await customRow('reddit').locator('#limit-reddit').inputValue()) === '4' &&
        (await p.locator('#settings :is(input[type=checkbox], [role=switch])').count()) === 0 &&
        (await row.locator('input').inputValue()) === '2',
      'saved sites reload under Custom websites with their own limits and no switches',
    );
    await p.locator('a[href="#timers"]').click();
    await popup.locator('#reddit .allowance').filter({ hasText: /4 min/ }).waitFor();
    const order = await p
      .locator('#timers section')
      .evaluateAll((cards) => cards.map((card) => card.dataset.site));
    check(order.join() === 'instagram,linkedin,reddit,x,example.org', 'timers follow the settings order');
    check(
      (await p.locator('#reddit input').inputValue()) === '4' &&
        (await p.locator('#x [data-action=start]').isHidden()),
      'per-site settings apply in popup and timers',
    );
    const custom = p.locator('#timers [data-site="example.org"]');
    await custom.locator('[data-action=start]').click();
    await custom.locator('[data-action=cancel]').waitFor();
    await display(website, true);
    await p.locator('a[href="#settings"]').click();
    await row.locator('input').fill('0');
    await saveOk();
    check((await read())['example.orgBreak'].cancelled, 'zero cancels a pending break without charging it');
    await row.locator('input').fill('2');
    check(await checkmark.isHidden(), 'editing a saved website limit clears the checkmark');
    await saveOk();
    await p.locator('a[href="#timers"]').click();
    await custom.locator('[data-action=start]').click();
    await custom.locator('[data-action=cancel]').waitFor();
    await p.evaluate(() => {
      const start = Date.now() - 500;
      return chrome.storage.local.set({
        'example.orgBreak': { site: 'example.org', start, end: start + 1700, spent: 0 },
      });
    });
    await display(website, false);
    await display(x, true);
    await display(reddit, true);
    await display(website, true);
    await custom
      .locator('.restriction')
      .filter({ hasText: /Request you next break in/ })
      .waitFor();
    await p.locator('a[href="#settings"]').click();
    await customRow('reddit').locator('.remove').click();
    await saveOk();
    await display(reddit, false);
    await display(website, true);
    await display(x, true);
    const [updated] = await registered();
    check(
      updated.matches.length === 3 && updated.matches.every((match) => !match.includes('reddit.com')),
      'removing one feed keeps the other registered hosts intact',
    );
    await customRow('x').locator('.remove').click();
    await row.locator('.remove').click();
    await saveOk();
    for (const tab of tabs) await display(tab, false);
    await popup.locator('#reddit').waitFor({ state: 'detached' });
    const retired = await p.evaluate(() => removed.flat());
    check(
      retired.sort().join() === hosts.sort().join() && !(await registered()).length,
      'removal unregisters the scripts and releases only the opted-in hosts',
    );
    await website.reload();
    await display(website, false);
    await address.fill('example.org');
    await saveOk();
    await p.locator('a[href="#timers"]').click();
    await custom
      .locator('.restriction')
      .filter({ hasText: /Request you next break in/ })
      .waitFor();
    check(await custom.locator('[data-action=start]').isHidden(), 'removing and re-adding keeps cooldown');
  } finally {
    await ctx?.close();
    rmSync(temp, { recursive: true, force: true });
  }
};
