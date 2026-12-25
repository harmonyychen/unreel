// Offline regression suite for Unreel. Chrome sees Instagram and LinkedIn URLs, but Playwright
// serves all documents from synthetic fixtures and aborts other requests.
const { chromium } = require('playwright');
const path = require('node:path');
const { realpathSync } = require('node:fs');
const { createHash } = require('node:crypto');
const ext = realpathSync(path.resolve(__dirname, '../extension'));
const base = 'https://www.instagram.com';
const manifest = require(path.join(ext, 'manifest.json'));
// Unpacked builds without a manifest key get a Chrome ID based on their path.
const extensionId = createHash('sha256')
  .update(ext, process.platform === 'win32' ? 'utf16le' : 'utf8')
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
const popupURL = 'chrome-extension://' + extensionId + '/' + manifest.action.default_popup;
const optionsURL = 'chrome-extension://' + extensionId + '/' + manifest.options_page;
const failures = [];
let passed = 0;
const check = (test, name, detail = '') => {
  if (!test) {
    failures.push(name);
    console.error('FAIL', name, detail);
  } else {
    passed++;
    console.log('ok', name);
  }
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  require('./budget.cjs')(check);
  // Use a disposable browser profile and prevent external DNS resolution.
  const ctx = await chromium.launchPersistentContext('', {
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
  try {
    // Only mocked page navigations are expected. Record any other requests.
    const requests = [];
    await ctx.route(/^https?:/, (r) => {
      const req = r.request();
      const url = new URL(req.url());
      if (!req.isNavigationRequest()) {
        requests.push(req.url());
        return r.abort();
      }
      let html = '<main id="normal">Home</main>';
      if (url.pathname === '/test/') html = '<nav><a href="/reels/" id="nav">Reels</a></nav><main></main>';
      if (url.pathname === '/p/matching/')
        html =
          '<link rel="canonical" href="https://www.instagram.com/u/reel/matching/"><main>content</main>';
      if (url.pathname === '/p/another/')
        html =
          '<meta property="og:url" content="https://www.instagram.com/reel/another/"><main>content</main>';
      if (url.pathname === '/p/plain/')
        html =
          '<main><article><video id="regular"></video></article><section><a href="/p/id/"><svg aria-label="Reel"></svg></a></section></main>';
      return r.fulfill({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<!doctype html>' + html,
      });
    });

    // Shared navigation and DOM helpers for the fixture pages.
    const p = ctx.pages()[0];
    p.setDefaultTimeout(2000);
    p.on('pageerror', (err) => failures.push(String(err)));
    p.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text());
    });
    const go = async (url) => {
      try {
        await p.goto(url, { waitUntil: 'commit' });
      } catch (e) {
        if (!/ERR_ABORTED|interrupted/.test(e.message)) throw e;
      }
    };
    const home = async (name, url = base + '/') => {
      await p.waitForURL(url, { timeout: 950 }).catch(() => {});
      check(p.url() === url, name, p.url());
    };
    const set = async (html) => {
      await p.evaluate((html) => (document.body.innerHTML = html), html);
      await delay(25);
    };
    const visible = async (id, expected) =>
      check(
        (await p.locator('#' + id).evaluate((el) => el.checkVisibility())) === expected,
        id + ' ' + (expected ? 'visible' : 'hidden')
      );
    const route = async (path, type = 'pushState') =>
      p
        .evaluate(({ path, type }) => history[type]({}, '', path), { path, type })
        .catch((e) => {
          if (!e.message.includes('context was destroyed')) throw e;
        });

    // Confirm that Chromium actually loaded the extension before running the suite.
    check(
      manifest.action.default_popup === 'popup.html' &&
        manifest.options_page === 'options.html' &&
        manifest.background?.service_worker === 'startup.js' &&
        manifest.permissions?.join(',') === 'storage,scripting' &&
        manifest.optional_host_permissions?.join(',') === '*://*/*' &&
        !manifest.host_permissions,
      'break timer popup and separate Options page with no extra required hosts'
    );
    await go(base + '/test/');
    await p.waitForLoadState();
    await visible('nav', false);
    if (failures.length) throw Error('Cannot see extension effects in test browser');

    // Direct links, aliases, and URLs that should remain available.
    const direct = [
      '/reel/',
      '/reels',
      '/reels/?next=1',
      '/reels/xyz',
      '/reel/Ab-_1/?igsh=ASx',
      '/reels/audio/123',
      '/alice.s/reel/A1/',
      '/alice.s/reels/',
      '/share/reel/_token/',
      '/ReEl/ABC/?q=1#listen',
      '/p/matching/',
      '/p/another/',
    ];
    for (const path of direct) {
      await go(base + path);
      await home('redirect ' + path);
    }
    for (const host of ['https://m.instagram.com', 'https://instagram.com']) {
      await go(host + '/reel/1234/');
      await home('redirect ' + host, host + '/');
    }
    for (const path of [
      '/p/ABC/',
      '/p/reel/',
      '/alice/',
      '/direct/t/reels/',
      '/stories/reel/123/',
      '/explore/tags/reels/',
      '/reel_fan/',
      '/accounts/login/?next=/reels/',
      '/share/p/abc/',
      '/p/plain/',
    ]) {
      await go(base + path);
      await delay(60);
      check(p.url() === base + path, 'preserve ' + path, p.url());
    }
    await visible('regular', true);
    await go('https://example.org/reels/');
    await p.waitForLoadState();
    await set('<a href="/reels/" id="offsite">OK</a>');
    await visible('offsite', true);
    await go(base + '/');
    await p.waitForLoadState();

    // Same-document navigation on Instagram.
    await route('/reels/');
    await home('pushState blocked');
    await route('/kay/reel/AA/', 'replaceState');
    await home('replaceState blocked');
    await route('/direct/t/1234/');
    await delay(50);
    check(p.url().endsWith('/direct/t/1234/'), 'SPA chat allowed');
    await route('/');

    // Feed posts, profile grids, music, and ordinary videos.
    await set(`<nav>
   <a id="bare" href="/reels">Reels</a>
   <a id="share" href="https://instagram.com/share/reel/ID/">shared</a>
   <a id="ext" href="https://example.com/reel/abc/">not IG</a>
   <a id="external" href="https://www.instagram.com.example.com/reel/id/">lookalike</a>
   <a id="profile" href="/kim/reels/">tab</a>
   <button id="badged"><svg aria-label="Reels"></svg></button>
   <a href="/reel_friend/" id="handle">handle</a>
   <a id="dm" href="/direct/inbox/">Messages</a>
   <a id="query" href="/explore/?next=/reels/">Search</a>
   </nav>
   <main><article id="feed"><a href="/u/reel/id/"><time>Yesterday</time></a><video id="v"></video></article>
   <article id="normal"><video></video><a href="/p/abc/">Yesterday</a></article>
   <article id="photo"><a href="/reels/audio/123">song</a><img alt="photo"></article>
   <article id="multi"><div aria-label="Carousel"><video></video><img alt="photo"></div><a href="/reels/audio/123">song</a></article>
   <article id="slideshow"><ul><li><video></video></li><li><img alt="two"></li></ul><a href="/reels/audio/123/">Sound</a></article>
   <article id="music"><a href="/reels/audio/123">song</a><video></video></article>
   <article id="grid"><div><a id="tile" href="/p/ABC/"><img alt="grid image"><svg aria-label="Reel"></svg></a></div>
   <div><a id="picture" href="/sam/p/ABC/"><img alt="another picture"></a></div>
   <div><a id="named" href="/sam/reel/ABC/"><img alt="reel"></a></div></article>
   <div role="dialog"><button id="close">Close</button><video id="viewer"></video><a href="/reels/audio/123/">Audio</a></div>
   <div role="dialog"><video id="dmVideo"></video></div>
   </main>`);
    for (const id of ['bare', 'share', 'profile', 'badged', 'feed', 'tile', 'named', 'viewer', 'music'])
      await visible(id, false);
    for (const id of [
      'ext',
      'external',
      'handle',
      'dm',
      'query',
      'normal',
      'photo',
      'grid',
      'picture',
      'close',
      'dmVideo',
      'multi',
      'slideshow',
    ])
      await visible(id, true);

    // Exercise real playback events without reading media files.
    const paused = await p.evaluate(async () => {
      const v = document.querySelector('#v'),
        ordinary = document.querySelector('#dmVideo');
      for (const item of [v, ordinary]) {
        item.srcObject = document.createElement('canvas').captureStream();
        item.muted = true;
        item.play().catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 100));
      return [v.paused, ordinary.paused];
    });
    check(paused[0] && !paused[1], 'real playback stopped only on hidden video', paused);

    // Recheck dynamically inserted and repurposed cards.
    await p.evaluate(() => {
      document.querySelector('#feed a').href = '/p/id/';
      document.querySelector('#tile svg').remove();
      document.querySelector('#picture').href = '/reel/b/';
      document
        .querySelector('main')
        .insertAdjacentHTML(
          'beforeend',
          '<article id="dynamic"><video></video><a href="/reel/foo/">new</a></article>'
        );
    });
    await visible('feed', true);
    await visible('v', true);
    await visible('tile', true);
    await visible('picture', false);
    await visible('dynamic', false);
    await p.evaluate(() => document.querySelector('#viewer').nextElementSibling.remove());
    await visible('viewer', true);
    await p.evaluate(() => document.querySelector('#badged svg').setAttribute('aria-label', 'Home'));
    await visible('badged', true);
    await route('/direct/t/1234/');

    // Direct messages, Stories, and masked Reel viewers.
    await set(`<main>
   <div><video id="large" style="height:90vh"></video><a href="/reels/audio/45">Music</a></div>
   <div><video id="personal" style="height:90vh"></video></div>
   <div><video id="small" style="height:10vh"></video><a href="/reels/audio/42">Song</a></div>
   <a id="inbox" href="/direct/inbox/">Inbox</a></main>`);
    await visible('large', true);
    await visible('personal', true);
    await visible('small', true);
    await visible('inbox', true);
    await route('/');
    const stopped = await p.evaluate(() => {
      const a = document.createElement('a');
      a.href = '/friend/reel/ID/';
      document.body.appendChild(a);
      return !a.dispatchEvent(new MouseEvent('click', { cancelable: true, bubbles: true }));
    });
    check(stopped, 'blocked a click before the first DOM scan');
    await route('/stories/me/12/');
    await set(
      '<article id="story"><video id="storyVideo"></video><a href="/reels/audio/123/">Music</a></article>'
    );
    await visible('story', true);
    await visible('storyVideo', true);
    await route('/p/aaa/');
    await set(
      '<main><div role="dialog"><video></video><a href="/reels/audio/123/">Music</a></div></main>'
    ).catch(() => {});
    await home('SPA masked Reel redirected');
    await go(base + '/');
    await p.waitForLoadState();

    // Embedded viewers and browser history.
    await set('<iframe src="https://www.instagram.com/reel/ID/embed/"></iframe>');
    await delay(100);
    check(
      p.frames().some((f) => f.url() === 'about:blank') && p.url() === base + '/',
      'embed blocked without redirecting parent',
      p.frames().map((f) => f.url())
    );
    await go(base + '/direct/inbox/');
    await p.waitForLoadState();
    await route('/someuser/');
    await route('/reel/behind/');
    await home('SPA viewer removed from history');
    await p.goBack({ waitUntil: 'load' });
    await delay(75);
    check(
      !p.url().includes('/reel/') && (await p.locator('html').isVisible()),
      'browser Back returns a usable page',
      p.url()
    );
    await p.goForward({ waitUntil: 'load' });
    await delay(75);
    check(
      !p.url().includes('/reel/') && (await p.locator('html').isVisible()),
      'browser Forward stays outside Reels',
      p.url()
    );
    await set(
      '<main><article id="top"><video id="topVideo"></video></article><article><video id="adjacentVideo"></video><a href="/reel/two/">Another</a></article></main>'
    );
    await route('/p/abc123/');
    await p.evaluate(() => document.querySelector('#adjacentVideo').dispatchEvent(new Event('play')));
    await delay(50);
    check(p.url().endsWith('/p/abc123/'), 'secondary recommendations do not redirect the main post');
    await visible('topVideo', true);
    await visible('adjacentVideo', false);

    // Check exceptions for shared Reels across full and partial navigations.
    await require('./dm-tests.cjs')({ p, ctx, base, go, set, check, visible, route, delay, home });
    await require('./chat-boundaries.cjs')({ p, ctx, base, go, set, check, visible, route, delay, home });
    await require('./floating.cjs')({ p, ctx, base, go, set, check, visible, route, delay, home });
    await require('./linkedin.cjs')({ p, go, set, check, visible, route, delay });
    await require('./timers.cjs')({
      p,
      ctx,
      base,
      go,
      set,
      check,
      visible,
      route,
      delay,
      home,
      popupURL,
      optionsURL,
    });
    await require('./day.cjs')({ ctx, optionsURL, check });
    await require('./websites.cjs')(check);
    check(!requests.length, 'no background resource requests', requests);
  } finally {
    console.log({ passed, failures });
    await ctx.close();
    if (failures.length) process.exitCode = 1;
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
