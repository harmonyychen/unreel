// Exercise the packaged popup against open, offline tabs. No system clock changes.
module.exports = async ({ p, ctx, base, go, set, check, visible, route, delay, home, popupURL }) => {
  const linkedIn = await ctx.newPage();
  const reel = await ctx.newPage();
  const permalink = base + '/reel/Timer_1/';
  let popup;
  const openPopup = async () => {
    popup = await ctx.newPage();
    popup.setDefaultTimeout(2500);
    popup.on('pageerror', (error) => check(false, 'popup script error', String(error)));
    await popup.goto(popupURL);
  };
  const slider = (site) => popup.locator('#' + site + ' input[type="range"]');
  const button = (site, action) => popup.locator(`#${site} button[data-action="${action}"]`);
  const deadline = (site) =>
    popup.evaluate(async (key) => (await chrome.storage.local.get(key))[key], site + 'Until');
  const checkActive = async (site) => {
    await button(site, 'stop').waitFor({ state: 'visible' });
    const output = popup.locator('#' + site + ' output:visible');
    check(/\d/.test(await output.first().innerText()), site + ' shows a countdown');
  };
  const start = async (site) => {
    const minutes = site === 'instagram' ? 1 : 30;
    await slider(site).press('Home');
    await slider(site).press(minutes === 1 ? 'ArrowRight' : 'End');
    check(Number(await slider(site).inputValue()) === minutes, site + ' accepts ' + minutes + ' min');
    const before = Date.now();
    await button(site, 'start').click();
    await checkActive(site);
    const until = await deadline(site);
    const started = until - minutes * 60000;
    check(started >= before - 1000 && started <= Date.now() + 1000, site + ' stores a deadline', until);
    return until;
  };
  const stop = async (site) => {
    await button(site, 'stop').click();
    await button(site, 'stop').waitFor({ state: 'hidden' });
    check(!((await deadline(site)) > Date.now()), site + ' ends the break early');
  };
  const feeds = async (instagramOpen, linkedinOpen) => {
    for (const [tab, id, open] of [
      [p, 'igCard', instagramOpen],
      [linkedIn, 'liCard', linkedinOpen],
    ]) {
      const card = tab.locator('#' + id);
      await card.waitFor({ state: open ? 'visible' : 'hidden', timeout: 4000 }).catch(() => {});
      check(
        (await card.count()) === 1 && (await card.isVisible()) === open,
        id + (open ? ' available during break' : ' blocked outside break')
      );
    }
    await visible('igNav', instagramOpen);
    await visible('igPhoto', true);
  };

  try {
    await go(base + '/');
    await p.waitForLoadState();
    await set(`<nav><a id="igNav" href="/reels/">Reels</a></nav>
      <main><article id="igCard"><a href="/reel/Timer_1/">Reel</a></article>
      <article id="igPhoto"><a href="/p/Photo/">Photo</a></article></main>`);
    await linkedIn.goto('https://www.linkedin.com/feed/foryou/');
    await linkedIn.evaluate(() => {
      document.body.innerHTML = '<main><div role="feed"><article id="liCard">Update</article></div></main>';
    });
    await openPopup();
    await feeds(false, false);
    for (const site of ['instagram', 'linkedin']) {
      const bounds = await slider(site).evaluate((el) => [el.min, el.max, el.step || '1', el.value]);
      check(bounds.join(',') === '0,30,1,0', site + ' starts at zero with one-minute steps', bounds);
      check(await button(site, 'start').isDisabled(), site + ' rejects zero minutes');
      check(await button(site, 'stop').isHidden(), site + ' initially has no break to end');
    }

    await popup.locator('#instagram .ticks').getByText('15', { exact: true }).click();
    check((await slider('instagram').inputValue()) === '15', 'clicking a scale label selects its duration');
    check(!(await deadline('instagram')), 'choosing minutes does not start a break');
    await feeds(false, false);
    await popup.locator('#instagram .ticks').getByText('0', { exact: true }).click();
    check(await button('instagram', 'start').isDisabled(), 'selecting zero leaves blocking on');

    const igUntil = await start('instagram');
    await feeds(true, false);
    const liUntil = await start('linkedin');
    await feeds(true, true);
    await linkedIn.goto('https://www.linkedin.com/feed/network/');
    await linkedIn.evaluate(() => {
      document.body.innerHTML =
        '<main><div role="list" data-testid="NetworkFeedListCollection"><div id="liCard">Post</div></div></main>';
    });
    await feeds(true, true);
    await popup.close();
    await reel.goto(permalink);
    await openPopup();
    await checkActive('instagram');
    await checkActive('linkedin');
    check((await deadline('instagram')) === igUntil, 'reopening keeps the Instagram deadline');
    check((await deadline('linkedin')) === liUntil, 'reopening keeps the LinkedIn deadline');
    check(
      reel.url() === permalink && (await reel.locator('#normal').isVisible()),
      'fresh Reel opens on break'
    );

    await stop('instagram');
    await feeds(false, true);
    await start('instagram');
    await stop('linkedin');
    await feeds(true, false);
    await start('linkedin');
    await feeds(true, true);

    // Shorten both breaks and close the popup. Open tabs must enforce expiry themselves.
    await reel.goto(permalink);
    await popup.evaluate(() => {
      const until = Date.now() + 1200;
      return chrome.storage.local.set({ instagramUntil: until, linkedinUntil: until });
    });
    await popup.close();
    await delay(100);
    await feeds(true, true);
    check(reel.url() === permalink, 'Reel stays open until the deadline');
    await feeds(false, false);
    await reel.waitForURL(base + '/', { timeout: 4000 }).catch(() => {});
    check(reel.url() === base + '/', 'expiry closes an open Reel without the popup', reel.url());
    await route('/reels/');
    await home('expiry blocks in-page navigation to Reels');
    await go(permalink);
    await home('expiry blocks a fresh direct Reel URL');
    await openPopup();
    for (const site of ['instagram', 'linkedin']) {
      check(await button(site, 'stop').isHidden(), site + ' expired break stays over on reopening');
    }
    await popup.evaluate(() =>
      chrome.storage.local.set({
        instagramUntil: Date.now() + 31 * 60_000,
        linkedinUntil: 'invalid',
      })
    );
    await popup.reload();
    await delay(80);
    for (const site of ['instagram', 'linkedin']) {
      check(await button(site, 'stop').isHidden(), site + ' ignores invalid or overlong breaks');
    }
    await popup.evaluate(() => chrome.storage.local.clear());
  } finally {
    if (popup && !popup.isClosed()) await popup.close();
    await reel.close();
    await linkedIn.close();
  }
};
