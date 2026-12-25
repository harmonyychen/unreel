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
  const duration = (site, tab = options) => tab.locator('#' + site + ' input[type="number"]');
  const included = (site) => options.locator('#' + site + ' input[type="checkbox"]');
  const button = (site, action, tab = options) => tab.locator(`#${site} button[data-action="${action}"]`);
  const startButton = () => options.locator('#start');
  const unavailable = async (control) => (await control.isHidden()) || (await control.isDisabled());
  const locked = async (site, tab = options) =>
    (await unavailable(duration(site, tab))) && (await unavailable(button(site, 'choose', tab)));
  const checkIdle = async (site) => {
    const section = options.locator('#' + site);
    const choose = button(site, 'choose');
    await choose.waitFor({ state: 'visible', timeout: 4000 });
    check(
      (await choose.isEnabled()) && /start break/i.test(await choose.innerText()) &&
        (await section.locator('.state').filter({ hasText: /no active break/i }).isVisible()) &&
        (await section.locator('.allowance').isVisible()),
      site + ' offers a break directly on the idle card'
    );
    check(
      (await duration(site).isHidden()) && (await included(site).isHidden()) &&
        (await button(site, 'cancel').isHidden()),
      site + ' keeps setup controls hidden until requested'
    );
  };
  const openEditor = async (site, tab = options) => {
    await button(site, 'choose', tab).click({ timeout: 4000 });
    await duration(site, tab).waitFor({ state: 'visible' });
    check(
      (await button(site, 'cancel', tab).isVisible()) && (await tab.locator('#start').isVisible()),
      site + ' opens an editor that can be cancelled'
    );
  };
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
    check(await locked(site), site + ' cannot start a break while restricted');
  };
  // Shift only the previous timestamps. Let the final second of the cooldown expire normally.
  const finishCooldown = async (ended) => {
    const { site } = ended;
    const end = Date.now() - cooldown + 1300;
    await seed({ ...ended, start: end - (ended.end - ended.start), end });
    await delay(100);
    check(await locked(site), site + ' cannot start during a partial cooldown');
    await checkIdle(site);
    check(Date.now() >= end + cooldown, site + ' cooldown lasts 30 minutes after the actual end');
  };
  const checkToolbar = async (state) => {
    const editors = popup.locator(
      'input, select, textarea, [contenteditable="true"], [role="slider"], a[href], ' +
        '#start, :is(button, [role="button"]):not([data-action="stop"])'
    );
    check((await editors.count()) === 0, 'toolbar offers no way to start a break ' + state);
  };
  const checkActive = async (site, tab) => {
    await button(site, 'stop', tab).waitFor({ state: 'visible' });
    const output = tab.locator('#' + site + ' output:visible');
    const label = tab === popup ? 'toolbar' : 'Options';
    const text = await output.first().innerText();
    check(/\d+:\d{2}/.test(text), site + ' shows a countdown in ' + label);
    if (tab !== popup) {
      check(await locked(site, tab), site + ' active break cannot be extended in Options');
      check(await tab.locator('#' + site + ' .track').isVisible(), site + ' shows progress while active');
    }
  };
  const start = async (site, changeDuration = false) => {
    const minutes = site === 'instagram' ? 1 : 5;
    const other = site === 'instagram' ? 'linkedin' : 'instagram';
    const previous = await record(site);
    if (await duration(site).isHidden()) await openEditor(site);
    if (changeDuration) {
      await duration(site).fill('1');
      await delay(1500);
    }
    const selectedAt = Date.now();
    await duration(site).fill(String(minutes));
    check(Number(await duration(site).inputValue()) === minutes, site + ' accepts ' + minutes + ' min');
    check(await included(site).isChecked(), site + ' included after entering minutes');
    check(await startButton().isDisabled(), site + ' cannot start immediately');
    await options.locator('#start:enabled').waitFor({ state: 'visible', timeout: 15000 });
    check(
      Date.now() - selectedAt >= 10000,
      site + ' waits ten seconds after ' + (changeDuration ? 'changing' : 'selecting') + ' the duration'
    );
    const waiting = await record(site);
    check(waiting?.end === previous?.end, site + ' still requires a click after the wait');
    if (!previous && site === 'instagram') {
      check(
        (await duration(other).inputValue()) === '0' && !(await record(other)),
        'selecting zero cancels the previous wait even after ten seconds'
      );
    }
    const before = Date.now();
    await startButton().click();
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
        (await duration(site, tab).inputValue()) === '0' &&
          (await locked(site, tab)) &&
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
        await allowance.filter({ hasText: /30 min left today/ }).waitFor({ state: 'visible' });
      }
      await checkIdle(site);
      const bounds = await duration(site).evaluate((el) => [el.min, el.max, el.step || '1', el.value]);
      check(bounds.join(',') === '0,5,1,0', site + ' starts at zero with one-minute steps', bounds);
      check(await included(site).isChecked(), site + ' initially included');
      check(await options.locator('#' + site + ' .track').isHidden(), site + ' starts without progress');
      check(await button(site, 'stop').isHidden(), site + ' initially has no break to end');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar starts blocked');
    }

    check((await startButton().count()) === 1, 'one shared Start button');
    check(await startButton().isHidden(), 'first visit opens the two idle cards without setup');
    await openEditor('instagram');
    await checkIdle('linkedin');
    check(await startButton().isDisabled(), 'zero minutes cannot start a break');
    await included('instagram').uncheck();
    await duration('instagram').fill('3');
    check(await included('instagram').isChecked(), 'positive duration includes an unchecked site');
    check(await startButton().isDisabled(), 'edited minutes require a wait');
    check(!(await record('instagram')), 'choosing minutes does not start a break');
    await feeds(false, false);
    await button('instagram', 'cancel').click();
    await checkIdle('instagram');
    check(
      (await startButton().isHidden()) && !(await record('instagram')),
      'cancelling the only editor returns to idle without granting access'
    );
    await openEditor('instagram');
    check((await duration('instagram').inputValue()) === '0', 'cancel discards the pending duration');
    await duration('instagram').fill('3');
    await options.reload();
    for (const site of sites) await checkIdle(site);
    check(await startButton().isHidden(), 'reload returns to idle cards');
    await options.locator('nav a[href="#settings"]').click();
    await options.locator('#settings').waitFor({ state: 'visible' });
    await options.locator('nav a[href="#timers"]').click();
    for (const site of sites) await checkIdle(site);
    await openEditor('instagram');
    check(
      (await duration('instagram').inputValue()) === '0' && (await startButton().isDisabled()),
      'reloading Options forgets a pending selection'
    );
    await duration('instagram').fill('3');
    await duration('instagram').fill('0');
    check(await startButton().isDisabled(), 'selecting zero leaves blocking on');
    await openEditor('linkedin');
    check(await duration('instagram').isVisible(), 'opening LinkedIn keeps the Instagram editor open');
    await duration('linkedin').fill('5');
    await duration('linkedin').fill('0');

    const instagram = await start('instagram');
    await feeds(true, false);
    await checkIdle('linkedin');
    check(await startButton().isHidden(), 'confirming a break closes the other zero-minute editor');
    check(!(await record('linkedin')), 'zero minutes excludes LinkedIn from the first break');
    const linkedin = await start('linkedin', true);
    await feeds(true, true);
    check(await startButton().isHidden(), 'no additional start while both breaks are active');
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
    await openEditor('instagram', otherOptions);
    await duration('instagram', otherOptions).fill('5');
    await openEditor('instagram');
    check(
      (await duration('instagram').inputValue()) === '0',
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
      await checkIdle(other);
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
