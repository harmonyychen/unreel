// Only Options starts breaks. The toolbar can show time left and end a break.
module.exports = async ({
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
  optionsURL,
  popupURL,
}) => {
  const linkedIn = await ctx.newPage();
  const reel = await ctx.newPage();
  const permalink = base + '/reel/Timer_1/';
  let options, otherOptions, popup;
  const openPage = async (url) => {
    const tab = await ctx.newPage();
    tab.setDefaultTimeout(2500);
    tab.on('pageerror', (error) => check(false, 'script error in ' + url, String(error)));
    await tab.goto(url);
    return tab;
  };
  const slider = (site, tab = options) => tab.locator('#' + site + ' input[type="range"]');
  const button = (site, action, tab = options) => tab.locator(`#${site} button[data-action="${action}"]`);
  const deadline = (site) =>
    options.evaluate(async (key) => (await chrome.storage.local.get(key))[key], site + 'Until');
  const checkToolbar = async (state) => {
    const editors = popup.locator(
      'input, select, textarea, [contenteditable="true"], [role="slider"], .ticks, a[href], ' +
        '[data-action="start"], :is(button, [role="button"]):not([data-action="stop"])'
    );
    check((await editors.count()) === 0, 'toolbar offers no way to start a break ' + state);
  };
  const checkActive = async (site, tab) => {
    await button(site, 'stop', tab).waitFor({ state: 'visible' });
    const output = tab.locator('#' + site + ' output:visible');
    const label = tab === popup ? 'toolbar' : 'Options';
    check(/\d/.test(await output.first().innerText()), site + ' shows a countdown in ' + label);
    if (tab !== popup) {
      const unavailable = async (control) => (await control.isHidden()) || (await control.isDisabled());
      check(
        (await unavailable(slider(site, tab))) && (await unavailable(button(site, 'start', tab))),
        site + ' active break cannot be extended in Options'
      );
    }
  };
  const start = async (site, changeDuration = false) => {
    const minutes = site === 'instagram' ? 1 : 30;
    await slider(site).press('Home');
    if (changeDuration) {
      await slider(site).press('ArrowRight');
      await delay(1500);
    }
    const selectedAt = Date.now();
    await slider(site).press(minutes === 1 ? 'ArrowRight' : 'End');
    check(Number(await slider(site).inputValue()) === minutes, site + ' accepts ' + minutes + ' min');
    check(await button(site, 'start').isDisabled(), site + ' cannot start immediately');
    await options.waitForFunction(
      (id) => document.querySelector(`#${id} button[data-action="start"]`)?.matches(':enabled'),
      site,
      { polling: 25, timeout: 15000 }
    );
    check(
      Date.now() - selectedAt >= 10000,
      site + ' waits ten seconds after ' + (changeDuration ? 'changing' : 'selecting') + ' the duration'
    );
    check(!((await deadline(site)) > Date.now()), site + ' still requires a click after the wait');
    const before = Date.now();
    await button(site, 'start').click();
    await checkActive(site, options);
    await checkActive(site, popup);
    if (otherOptions) await checkActive(site, otherOptions);
    const until = await deadline(site);
    const started = until - minutes * 60000;
    check(started >= before - 1000 && started <= Date.now() + 1000, site + ' stores a deadline', until);
    return until;
  };
  const stop = async (site, source) => {
    await button(site, 'stop', source).click();
    await button(site, 'stop', popup).waitFor({ state: 'hidden' });
    for (const tab of [options, otherOptions]) {
      await slider(site, tab).waitFor({ state: 'visible' });
      check(
        (await slider(site, tab).inputValue()) === '0' &&
          (await button(site, 'start', tab).isDisabled()) &&
          (await button(site, 'stop', tab).isHidden()),
        site + ' resets to zero in ' + (tab === options ? 'Options' : 'the second Options tab')
      );
    }
    check(!((await deadline(site)) > Date.now()), site + ' ends the break early');
    await checkToolbar('after stopping ' + site);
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
    options = await openPage(optionsURL);
    popup = await openPage(popupURL);
    await feeds(false, false);
    await checkToolbar('while blocked');
    for (const site of ['instagram', 'linkedin']) {
      const bounds = await slider(site).evaluate((el) => [el.min, el.max, el.step || '1', el.value]);
      check(bounds.join(',') === '0,30,1,0', site + ' starts at zero with one-minute steps', bounds);
      check(await button(site, 'start').isDisabled(), site + ' rejects zero minutes');
      check(await button(site, 'stop').isHidden(), site + ' initially has no break to end');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar starts blocked');
    }

    await options.locator('#instagram .ticks').getByText('15', { exact: true }).click();
    check((await slider('instagram').inputValue()) === '15', 'clicking a scale label selects its duration');
    check(await button('instagram', 'start').isDisabled(), 'quick picks also require a wait');
    check(!(await deadline('instagram')), 'choosing minutes does not start a break');
    await feeds(false, false);
    await options.reload();
    check(
      (await slider('instagram').inputValue()) === '0' && (await button('instagram', 'start').isDisabled()),
      'reloading Options forgets a pending selection'
    );
    await options.locator('#instagram .ticks').getByText('15', { exact: true }).click();
    await options.locator('#instagram .ticks').getByText('0', { exact: true }).click();
    check(await button('instagram', 'start').isDisabled(), 'selecting zero leaves blocking on');
    await slider('linkedin').press('End');
    await slider('linkedin').press('Home');

    const igUntil = await start('instagram');
    await feeds(true, false);
    check(
      (await button('linkedin', 'start').isDisabled()) && !(await deadline('linkedin')),
      'selecting zero cancels the previous wait even after ten seconds'
    );
    const liUntil = await start('linkedin', true);
    await feeds(true, true);
    await checkToolbar('during active breaks');
    await linkedIn.goto('https://www.linkedin.com/feed/network/');
    await linkedIn.evaluate(() => {
      document.body.innerHTML =
        '<main><div role="list" data-testid="NetworkFeedListCollection"><div id="liCard">Post</div></div></main>';
    });
    await feeds(true, true);
    await popup.close();
    await options.close();
    await reel.goto(permalink);
    options = await openPage(optionsURL);
    otherOptions = await openPage(optionsURL);
    popup = await openPage(popupURL);
    for (const tab of [options, otherOptions, popup]) {
      await checkActive('instagram', tab);
      await checkActive('linkedin', tab);
    }
    check((await deadline('instagram')) === igUntil, 'reopening keeps the Instagram deadline');
    check((await deadline('linkedin')) === liUntil, 'reopening keeps the LinkedIn deadline');
    check(
      reel.url() === permalink && (await reel.locator('#normal').isVisible()),
      'fresh Reel opens on break'
    );

    await stop('instagram', popup);
    await feeds(false, true);
    check((await deadline('linkedin')) === liUntil, 'toolbar stop preserves the LinkedIn deadline');
    await slider('instagram', otherOptions).press('End');
    check(
      (await slider('instagram').inputValue()) === '0',
      'unsaved duration stays local to one Options tab'
    );
    const restarted = await start('instagram');
    await stop('linkedin', options);
    await feeds(true, false);
    check((await deadline('instagram')) === restarted, 'Options stop preserves the Instagram deadline');
    await start('linkedin');
    await feeds(true, true);

    // Close every extension page. Open content tabs must enforce expiry themselves.
    await reel.goto(permalink);
    await popup.close();
    await otherOptions.close();
    await options.evaluate(() => {
      const until = Date.now() + 1200;
      return chrome.storage.local.set({ instagramUntil: until, linkedinUntil: until });
    });
    await options.close();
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
    options = await openPage(optionsURL);
    popup = await openPage(popupURL);
    await checkToolbar('after expiry');
    for (const site of ['instagram', 'linkedin']) {
      check(await button(site, 'stop').isHidden(), site + ' expired break stays over on reopening');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar stays blocked after expiry');
    }
    await options.evaluate(() =>
      chrome.storage.local.set({
        instagramUntil: Date.now() + 31 * 60_000,
        linkedinUntil: 'invalid',
      })
    );
    await options.reload();
    await delay(80);
    for (const site of ['instagram', 'linkedin']) {
      check(await button(site, 'stop').isHidden(), site + ' ignores invalid or overlong breaks');
    }
    await options.evaluate(() => chrome.storage.local.clear());
  } finally {
    for (const tab of [options, otherOptions, popup]) {
      if (tab && !tab.isClosed()) await tab.close();
    }
    await reel.close();
    await linkedIn.close();
  }
};
