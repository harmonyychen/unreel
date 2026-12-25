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
  const minute = 60_000;
  const cooldown = 30 * minute;
  const sites = ['instagram', 'linkedin'];
  const cooling = /Cooldown ends in (30:00|29:\d{2})/i;
  const record = (site) =>
    options.evaluate(async (key) => (await chrome.storage.local.get(key))[key], site + 'Break');
  const seed = (value) =>
    options.evaluate((entry) => chrome.storage.local.set({ [entry.site + 'Break']: entry }), value);
  const restricted = async (site, pattern) => {
    for (const tab of [options, popup]) {
      const section = tab.locator('#' + site);
      await section.locator('.restriction').filter({ hasText: pattern }).waitFor({ state: 'visible' });
      check(await section.locator('.allowance').isVisible(), site + ' shows its daily allowance');
    }
    check(
      (await slider(site).isDisabled()) && (await button(site, 'start').isDisabled()),
      site + ' cannot start a break while restricted'
    );
  };
  // Shift only the previous timestamps. Let the final second of the cooldown expire normally.
  const finishCooldown = async (ended) => {
    const { site } = ended;
    const end = Date.now() - cooldown + 1300;
    await seed({ ...ended, start: end - (ended.end - ended.start), end });
    await delay(100);
    check(await slider(site).isDisabled(), site + ' cannot start during a partial cooldown');
    await options.waitForSelector('#' + site + ' input[type="range"]:enabled', { timeout: 4000 });
    check(Date.now() >= end + cooldown, site + ' cooldown lasts 30 minutes after the actual end');
  };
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
    const minutes = site === 'instagram' ? 1 : 5;
    const other = site === 'instagram' ? 'linkedin' : 'instagram';
    const previous = await record(site);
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
    const waiting = await record(site);
    check(waiting?.end === previous?.end, site + ' still requires a click after the wait');
    if (!previous && site === 'instagram') {
      check(
        (await slider(other).inputValue()) === '0' && (await button(other, 'start').isDisabled()),
        'selecting zero cancels the previous wait even after ten seconds'
      );
    }
    const before = Date.now();
    await button(site, 'start').click();
    await checkActive(site, options);
    await checkActive(site, popup);
    if (otherOptions) await checkActive(site, otherOptions);
    const active = await record(site);
    check(
      active.site === site &&
        active.start >= before &&
        active.start <= Date.now() &&
        active.end - active.start === minutes * minute,
      site + ' stores its start and deadline',
      active
    );
    const midnight = new Date(active.start).setHours(0, 0, 0, 0);
    const carried = previous
      ? (previous.start >= midnight ? previous.spent : 0) +
        Math.max(0, previous.end - Math.max(previous.start, midnight))
      : 0;
    check(active.spent === carried, site + ' carries forward only the time already used today', active);
    return active;
  };
  const stop = async (active, source) => {
    const { site } = active;
    const before = Date.now();
    await button(site, 'stop', source).click();
    await button(site, 'stop', popup).waitFor({ state: 'hidden' });
    for (const tab of [options, otherOptions]) {
      await tab.locator('#' + site + ' .restriction').waitFor({ state: 'visible' });
      check(
        (await slider(site, tab).inputValue()) === '0' &&
          (await slider(site, tab).isDisabled()) &&
          (await button(site, 'start', tab).isDisabled()) &&
          (await button(site, 'stop', tab).isHidden()),
        site + ' resets to zero in ' + (tab === options ? 'Options' : 'the second Options tab')
      );
    }
    const ended = await record(site);
    check(
      ended.site === site &&
        ended.start === active.start &&
        ended.spent === active.spent &&
        ended.end >= before &&
        ended.end <= Date.now() &&
        ended.end < active.end,
      site + ' early stop retains elapsed time and refunds the unused interval',
      ended
    );
    await checkToolbar('after stopping ' + site);
    await restricted(site, cooling);
    return ended;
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
    for (const site of sites) {
      for (const tab of [popup, options]) {
        const allowance = tab.locator('#' + site + ' .allowance');
        await allowance.filter({ hasText: /30/ }).waitFor({ state: 'visible' });
      }
      const bounds = await slider(site).evaluate((el) => [el.min, el.max, el.step || '1', el.value]);
      check(bounds.join(',') === '0,5,1,0', site + ' starts at zero with one-minute steps', bounds);
      check(await button(site, 'start').isDisabled(), site + ' rejects zero minutes');
      check(await button(site, 'stop').isHidden(), site + ' initially has no break to end');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar starts blocked');
    }

    await options.locator('#instagram .ticks').getByText('3', { exact: true }).click();
    check((await slider('instagram').inputValue()) === '3', 'clicking a scale label selects its duration');
    check(await button('instagram', 'start').isDisabled(), 'quick picks also require a wait');
    check(!(await record('instagram')), 'choosing minutes does not start a break');
    await feeds(false, false);
    await options.reload();
    check(
      (await slider('instagram').inputValue()) === '0' && (await button('instagram', 'start').isDisabled()),
      'reloading Options forgets a pending selection'
    );
    await options.locator('#instagram .ticks').getByText('3', { exact: true }).click();
    await options.locator('#instagram .ticks').getByText('0', { exact: true }).click();
    check(await button('instagram', 'start').isDisabled(), 'selecting zero leaves blocking on');
    await slider('linkedin').press('End');
    await slider('linkedin').press('Home');

    const instagram = await start('instagram');
    await feeds(true, false);
    check(await slider('linkedin').isEnabled(), 'Instagram break leaves LinkedIn available');
    const linkedin = await start('linkedin', true);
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
      for (const site of sites) await checkActive(site, tab);
    }
    check((await record('instagram')).end === instagram.end, 'reopening keeps the Instagram deadline');
    check((await record('linkedin')).end === linkedin.end, 'reopening keeps the LinkedIn deadline');
    check(
      reel.url() === permalink && (await reel.locator('#normal').isVisible()),
      'fresh Reel opens on break'
    );

    const stopped = await stop(instagram, popup);
    await feeds(false, true);
    await options.reload();
    await popup.reload();
    await restricted('instagram', cooling);
    check((await record('instagram')).end === stopped.end, 'cooldown persists after reloading both views');
    check((await record('linkedin')).end === linkedin.end, 'toolbar stop preserves the LinkedIn deadline');
    await finishCooldown(stopped);
    await otherOptions.waitForSelector('#instagram input[type="range"]:enabled', { timeout: 4000 });
    await slider('instagram', otherOptions).press('End');
    check(
      (await slider('instagram').inputValue()) === '0',
      'unsaved duration stays local to one Options tab'
    );
    const restarted = await start('instagram');
    const ended = await stop(linkedin, options);
    await feeds(true, false);
    check(
      (await record('instagram')).end === restarted.end,
      'Options stop preserves the Instagram deadline'
    );
    await finishCooldown(ended);
    const linkedinAgain = await start('linkedin');
    await feeds(true, true);

    // Move both real breaks near their deadlines. No extension UI is open at expiry.
    await reel.goto(permalink);
    await popup.close();
    await otherOptions.close();
    const end = Date.now() + 1800;
    const records = [restarted, linkedinAgain].map((active) => ({
      ...active,
      start: end - (active.end - active.start),
      end,
    }));
    for (const entry of records) await seed(entry);
    await options.close();
    await delay(100);
    await feeds(true, true);
    check(reel.url() === permalink, 'Reel stays open until the deadline');
    await feeds(false, false);
    check(Date.now() >= end, 'both breaks last until the deadline');
    options = await openPage(optionsURL);
    popup = await openPage(popupURL);
    for (const entry of records) {
      const expired = await record(entry.site);
      check(
        expired.start === entry.start && expired.end === entry.end && expired.spent === entry.spent,
        entry.site + ' natural expiry keeps the full break for daily accounting'
      );
      await restricted(entry.site, cooling);
    }
    await reel.waitForURL(base + '/', { timeout: 4000 }).catch(() => {});
    check(reel.url() === base + '/', 'expiry closes an open Reel without the popup', reel.url());
    await route('/reels/');
    await home('expiry blocks in-page navigation to Reels');
    await go(permalink);
    await home('expiry blocks a fresh direct Reel URL');
    await checkToolbar('after expiry');
    for (const site of sites) {
      check(await button(site, 'stop').isHidden(), site + ' expired break stays over on reopening');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar stays blocked after expiry');
    }

    // Exhaust each budget in turn. The other site should still have all 30 minutes.
    for (const site of sites) {
      await options.evaluate(() => chrome.storage.local.clear());
      const other = site === 'instagram' ? 'linkedin' : 'instagram';
      const now = Date.now();
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      const end = Math.max(midnight, now - cooldown - minute);
      const start = Math.max(midnight, end - 5 * minute);
      await seed({ site, start, end, spent: 30 * minute - (end - start) });
      await restricted(site, /Daily limit reached.*midnight/i);
      check(await slider(other).isEnabled(), site + ' limit leaves ' + other + ' available');
      check(
        /30/.test(await options.locator('#' + other + ' .allowance').innerText()),
        other + ' retains its own daily allowance'
      );
    }
    await checkToolbar('at the daily limit');

    const now = Date.now();
    await seed({ site: 'instagram', start: now, end: now + 6 * minute, spent: 0 });
    await seed({ site: 'linkedin', start: now, end: now + minute, spent: 30 * minute });
    await options.reload();
    await delay(80);
    for (const site of sites) {
      check(await button(site, 'stop').isHidden(), site + ' ignores overlong or over-budget breaks');
    }
    await options.evaluate(() => chrome.storage.local.set({ linkedinBreak: 'invalid' }));
    await delay(80);
    check(await button('linkedin', 'stop').isHidden(), 'invalid storage grants no break');
    await options.evaluate(() => chrome.storage.local.clear());
  } finally {
    for (const tab of [options, otherOptions, popup]) {
      if (tab && !tab.isClosed()) await tab.close();
    }
    await reel.close();
    await linkedIn.close();
  }
};
