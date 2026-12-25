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
  const extraHosts = [
    '*://localhost/*',
    '*://127.0.0.1/*',
    '*://instagram.com/*',
    '*://www.instagram.com/*',
    '*://linkedin.com/*',
    '*://www.linkedin.com/*',
  ];
  let ctx;
  try {
    cpSync(path.resolve(__dirname, '../extension'), ext, { recursive: true });
    const manifest = {
      ...require('../extension/manifest.json'),
      host_permissions: [...hosts, ...extraHosts],
    };
    writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
    const launch = () => chromium.launchPersistentContext(path.join(temp, 'profile'), {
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
    ctx = await launch();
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
        body: `<!doctype html>
          <style>
            nav { position: fixed; top: 10px; left: 10px; display: flex; }
            nav button, nav input { width: 100px; height: 32px; }
            main { margin-top: 60px; }
          </style>
          <nav><button id="menu" onclick="this.dataset.hit='yes'">Menu</button><input id="search"></nav>
          <main>${feed}</main>`,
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
      const overlay = tab.locator('#unreel-blocked');
      await overlay.waitFor({ state: blocked ? 'visible' : 'hidden' });
      if (!blocked) {
        await tab.locator('#items').waitFor();
        check(await tab.locator('#menu').isVisible(), tab.url() + ' is accessible');
        return;
      }
      check(
        await overlay.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return (
            box.left <= 0 &&
            box.top <= 0 &&
            box.right >= innerWidth &&
            box.bottom >= innerHeight &&
            style.backgroundColor === 'rgb(0, 0, 0)' &&
            style.backgroundImage === 'none' &&
            style.opacity === '1' &&
            !el.innerText.trim()
          );
        }),
        tab.url() + ' has a flat black overlay covering the viewport',
      );
    };
    const interact = async (tab, blocked) => {
      await tab.bringToFront();
      await tab.evaluate(() => {
        delete document.querySelector('#menu').dataset.hit;
        document.querySelector('#search').value = '';
      });
      // The last successful interaction left search focused. Try typing there
      // before clicking the fixed coordinates of the covered menu and input.
      if (blocked) await tab.keyboard.type('before');
      await tab.mouse.click(40, 26);
      await tab.mouse.click(150, 26);
      await tab.keyboard.type('sample');
      check(
        (await tab.locator('#menu').getAttribute('data-hit')) === (blocked ? null : 'yes') &&
          (await tab.locator('#search').inputValue()) === (blocked ? '' : 'sample'),
        tab.url() + (blocked ? ' blocks menu clicks and typing' : ' accepts menu clicks and typing'),
      );
    };
    const go = async (tab, path) => {
      await tab.evaluate((path) => history.pushState({}, '', path), path);
      await display(tab, true);
    };
    const playMedia = async (tab) => {
      await tab.bringToFront();
      await tab.evaluate(async () => {
        for (const selector of ['#items', 'nav']) {
          const video = document.createElement('video');
          const canvas = document.createElement('canvas');
          document.querySelector(selector).append(video);
          video.muted = true;
          video.srcObject = canvas.captureStream();
          video.play().catch(() => {});
          canvas.getContext('2d').fillRect(0, 0, 10, 10);
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      });
    };
    const checkMedia = async (tab, paused, label) => {
      const states = await tab.locator('video').evaluateAll((videos) => videos.map((v) => v.paused));
      check(states.length >= 2 && states.every((state) => state === paused), label);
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
    for (const tab of tabs) {
      await display(tab, false);
      await interact(tab, false);
    }
    await playMedia(x);
    await checkMedia(x, false, 'navigation and page videos play before blocking');
    for (const invalid of [
      '*.example.org',
      'https://user@example.org',
      'no spaces',
      'javascript:alert(1)',
      'chrome://settings/',
      'https://chromewebstore.google.com/',
      '127.1',
      'file:///downloads/',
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
      'custom domains use the existing Reddit and X storage keys',
    );
    for (const tab of tabs) await display(tab, true);
    await require('./overlay.cjs')({ ctx, check });
    await checkMedia(x, true, 'blocking pauses existing navigation and page videos');
    await playMedia(x);
    await checkMedia(x, true, 'blocking pauses newly inserted videos in both regions');
    for (const tab of tabs) await interact(tab, true);
    const [script] = await registered();
    check(
      script.persistAcrossSessions &&
        script.runAt === 'document_start' &&
        script.matches.sort().join() === hosts.sort().join(),
      'browser persists exactly the opted-in sites',
    );
    await go(reddit, '/r/example/comments/abc/title/');
    await interact(reddit, true);
    await go(reddit, '/r/example/new/');
    await go(x, '/messages');
    await go(x, '/explore');
    await go(x, '/abc/status/123');
    await go(x, '/abc');
    await interact(x, true);
    await go(x, '/home');
    await x.goto('https://x.com/another-profile');
    await display(x, true);
    await interact(x, true);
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
        (await popup.locator('#reddit input').inputValue()) === '4' &&
        (await p.locator('#x [data-action=start]').isHidden()) &&
        (await popup.locator('#x [data-action=start]').isHidden()),
      'per-site settings apply in popup and timers',
    );
    const custom = p.locator('#timers [data-site="example.org"]');
    const popupSite = popup.locator('section[data-site="example.org"]');
    const checkCooldown = async (label) => {
      for (const card of [custom, popupSite]) {
        await card.locator('.restriction').filter({ hasText: /Request your next break in/ }).waitFor();
        check(
          await card.locator('[data-action=start]').isHidden(),
          label + ' in ' + (card === custom ? 'Options' : 'the popup'),
        );
      }
    };
    await custom.locator('[data-action=start]').click();
    for (const card of [custom, popupSite]) await card.locator('[data-action=stop]').waitFor();
    await display(website, false);
    await interact(website, false);
    const started = (await read())['example.orgBreak'];
    check(
      started.start <= Date.now() && started.end - started.start === 120_000,
      'clicking Start break uncovers a custom site immediately for the selected duration',
    );
    await p.locator('a[href="#settings"]').click();
    await row.locator('input').fill('0');
    await saveOk();
    await popupSite.locator('.restriction').filter({ hasText: /Breaks are off/ }).waitFor();
    check(await popupSite.locator('[data-action=start]').isHidden(), 'zero disables popup breaks');
    await display(website, true);
    await interact(website, true);
    const stopped = (await read())['example.orgBreak'];
    check(stopped.end <= Date.now() && stopped.end < started.end, 'zero ends the active break immediately');
    await row.locator('input').fill('2');
    check(await checkmark.isHidden(), 'editing a saved website limit clears the checkmark');
    await saveOk();
    await p.locator('a[href="#timers"]').click();
    await checkCooldown('raising the cap keeps the cooldown');

    // Begin an independent break from the popup, then shorten its deadline
    // so the real-time expiry test runs in a few seconds.
    await p.evaluate(() => chrome.storage.local.remove('example.orgBreak'));
    const minutes = popupSite.locator('input[type=number]');
    const startButton = popupSite.locator('[data-action=start]');
    await minutes.waitFor();
    check((await minutes.inputValue()) === '2', 'the popup defaults to the custom daily limit');
    await minutes.fill('3');
    check(await startButton.isDisabled(), 'the popup rejects durations above the daily limit');
    await minutes.fill('1');
    await display(website, true);
    await startButton.click();
    for (const card of [custom, popupSite]) {
      await card.locator('[data-action=stop]').waitFor();
      check(await card.locator('[data-action=start]').isHidden(), 'an active break cannot be extended');
    }
    const active = (await read())['example.orgBreak'];
    check(active.end - active.start === 60_000, 'the popup starts the selected one-minute break');
    await display(website, false);
    await interact(website, false);
    await popup.reload();
    await popupSite.locator('[data-action=stop]').waitFor();
    check((await read())['example.orgBreak'].end === active.end, 'reopening preserves the popup deadline');
    await p.evaluate(
      (record) => chrome.storage.local.set({
        'example.orgBreak': { ...record, end: Date.now() + 2500 },
      }),
      active,
    );
    await playMedia(website);
    await checkMedia(website, false, 'media plays throughout the site during a break');
    await display(x, true);
    await display(reddit, true);
    await display(website, true);
    await interact(website, true);
    await checkMedia(website, true, 'expiry pauses previously playing media throughout the site');
    await checkCooldown('expiry enforces the cooldown');
    await p.locator('a[href="#settings"]').click();
    await customRow('reddit').locator('.remove').click();
    await saveOk();
    await display(reddit, false);
    await display(website, true);
    await display(x, true);
    const [updated] = await registered();
    check(
      updated.matches.length === 3 && updated.matches.every((match) => !match.includes('reddit.com')),
      'removing one website keeps the other registered hosts intact',
    );
    await customRow('x').locator('.remove').click();
    await row.locator('.remove').click();
    await saveOk();
    for (const tab of tabs) {
      await display(tab, false);
      await interact(tab, false);
    }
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
    await display(website, true);
    await interact(website, true);
    await p.locator('a[href="#timers"]').click();
    await checkCooldown('removing and re-adding keeps cooldown');

    // Default feed filters and optional whole-domain blocking are independent.
    await p.locator('a[href="#settings"]').click();
    const urls = [
      'https://www.instagram.com/direct/inbox/',
      'https://www.linkedin.com/jobs/',
      'http://localhost:8080/',
      'http://127.0.0.1:5000/',
    ];
    const extra = [];
    for (const url of urls) {
      const tab = await open(url);
      await display(tab, false);
      extra.push(tab);
      await address.fill(url);
      await p.locator('#add').click();
    }
    await saveOk();
    const matches = (await registered())[0].matches;
    check(
      extraHosts.every((host) => matches.includes(host)),
      'registration covers explicit domains and local web hosts',
    );
    for (const tab of extra) {
      await display(tab, true);
      await tab.reload();
      await display(tab, true);
    }
    for (const key of ['instagram.com', 'linkedin.com', 'localhost', '127.0.0.1']) {
      await customRow(key).locator('.remove').click();
    }
    await saveOk();
    for (const tab of extra) await display(tab, false);
    check(
      (await p.locator('#platforms .limit-row').count()) === 2,
      'removing whole-site entries keeps the two default filters',
    );

    // Simulate an update that clears the registration but preserves access
    // and saved limits. Do not open Options to repair it after the restart.
    await p.evaluate(() => chrome.scripting.unregisterContentScripts({ ids: ['unreel-websites'] }));
    await ctx.close();
    ctx = await launch();
    ctx.setDefaultTimeout(5000);
    await ctx.route(/^https?:/, (route) => route.fulfill({
      headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'none'" },
      contentType: 'text/html',
      body: '<!doctype html><body>Strict CSP</body>',
    }));
    const restored = await open('https://example.org/after-restart');
    await display(restored, true);
    check(
      await restored.locator('#unreel-blocked').evaluate((el) => el.matches(':modal')),
      'startup restores the modal on a strict CSP page with Options closed',
    );
  } finally {
    await ctx?.close();
    rmSync(temp, { recursive: true, force: true });
  }
};
