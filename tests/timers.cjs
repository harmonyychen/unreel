// Only Options requests breaks. Both views can cancel a wait or end a break.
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
  const button = (site, action, tab = options) => tab.locator(`#${site} button[data-action="${action}"]`);
  const unavailable = async (control) => (await control.isHidden()) || (await control.isDisabled());
  const locked = async (site, tab = options) =>
    (await unavailable(duration(site, tab))) &&
    (await unavailable(button(site, 'start', tab))) &&
    (await duration(site, tab).inputValue()) === '0';
  const checkIdle = async (site, tab = options) => {
    const section = tab.locator('#' + site);
    const field = duration(site, tab);
    const start = button(site, 'start', tab);
    await section.locator('button[data-action="start"]:enabled').waitFor({ timeout: 4000 });
    check(
      /start break/i.test(await start.innerText()) &&
        (await section
          .locator('.state')
          .filter({ hasText: /no active break/i })
          .isVisible()) &&
        (await section.locator('.allowance').isVisible()),
      site + ' offers a break directly on the idle card'
    );
    check(
      (await field.isVisible()) && (await field.isEnabled()) && (await field.inputValue()) === '5' &&
        (await section.locator('.actions .field .wait-time').isHidden()) &&
        (await section.locator('.actions .field').innerText()).trim() === 'min',
      site + ' displays the five-minute preset and unit without a countdown'
    );
  };
  const minute = 60_000;
  const cooldown = 30 * minute;
  const sites = ['instagram', 'linkedin'];
  const cooling = /Request you next break in (30:00|29:\d{2})/;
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
    await seed({ site, start: end - (ended.end - ended.start), end, spent: ended.spent });
    await delay(100);
    check(await locked(site), site + ' cannot start during a partial cooldown');
    await checkIdle(site);
    check(Date.now() >= end + cooldown, site + ' cooldown lasts 30 minutes after the actual end');
  };
  const checkToolbar = async (state) => {
    const editors = popup.locator(
      'input, select, textarea, [contenteditable="true"], [role="slider"], a[href], ' +
        ':is(button, [role="button"]):not([data-action="stop"], [data-action="cancel"])'
    );
    check((await editors.count()) === 0, 'toolbar offers no way to start a break ' + state);
  };
  const checkWaiting = async (site, tab) => {
    const section = tab.locator('#' + site);
    await button(site, 'cancel', tab).waitFor({ state: 'visible' });
    const countdown = tab === popup ? '.state' : '.actions .field .wait-time';
    await section.locator(countdown).filter({ hasText: /Starts in (10|[1-9])s/i }).waitFor();
    check(await button(site, 'stop', tab).isHidden(), site + ' can only be cancelled during the wait');
    if (tab !== popup) {
      check(
        (await section.locator('.state').innerText()).trim() === 'No active break' &&
          /^Starts in (10|[1-9])s$/.test((await section.locator('.actions .field').innerText()).trim()),
        site + ' Options shows the countdown in place of the minutes and keeps the idle badge'
      );
      check(
        (await duration(site, tab).isHidden()) && (await duration(site, tab).isDisabled()) &&
          (await unavailable(button(site, 'start', tab))),
        site + ' hides and disables the minutes input while waiting'
      );
    }
  };
  const checkActive = async (site, tab) => {
    await button(site, 'stop', tab).waitFor({ state: 'visible', timeout: 15000 });
    check(
      await button(site, 'cancel', tab).isHidden(),
      site + ' no longer offers cancellation after starting'
    );
    const output = tab.locator('#' + site + ' output:visible');
    const label = tab === popup ? 'toolbar' : 'Options';
    const text = await output.first().innerText();
    check(/\d+:\d{2}/.test(text), site + ' shows a countdown in ' + label);
    if (tab !== popup) {
      check(await locked(site, tab), site + ' active break cannot be extended in Options');
      check(await tab.locator('#' + site + ' .track').isVisible(), site + ' shows progress while active');
    }
  };
  const request = async (site, minutes) => {
    const field = duration(site);
    const action = button(site, 'start');
    const previous = await record(site);
    if ((await field.inputValue()) !== String(minutes)) await field.fill(String(minutes));
    check(Number(await field.inputValue()) === minutes, site + ' accepts ' + minutes + ' min');
    check(
      (await action.isEnabled()) &&
        /start break/i.test(await action.innerText()) &&
        (await record(site))?.end === previous?.end,
      site + ' needs a click to start the wait'
    );
    const before = Date.now();
    await action.click();
    for (const tab of [options, popup, otherOptions].filter(Boolean)) await checkWaiting(site, tab);
    const pending = await record(site);
    check(
      pending.site === site &&
        pending.requestedAt >= before &&
        pending.requestedAt <= Date.now() &&
        pending.start === pending.requestedAt + 10_000 &&
        pending.end - pending.start === minutes * minute,
      site + ' stores a ten-second wait followed by the full requested duration',
      pending
    );
    const midnight = new Date(pending.requestedAt).setHours(0, 0, 0, 0);
    const carried = previous
      ? (previous.start >= midnight ? previous.spent : 0) +
        Math.max(0, previous.end - Math.max(previous.start, midnight))
      : 0;
    check(pending.spent === carried, site + ' carries forward only the time already used today', pending);
    return pending;
  };
  const cancel = async (site, source) => {
    await button(site, 'cancel', source).click();
    for (const tab of [options, popup]) {
      await button(site, 'cancel', tab).waitFor({ state: 'hidden' });
      const section = tab.locator('#' + site);
      check(
        (await section.locator('.restriction').isHidden()) &&
          /30 min left today/.test(await section.locator('.allowance').innerText()),
        site + ' cancellation costs no allowance or cooldown'
      );
    }
    await checkIdle(site);
  };
  const restartedBreak = async (site, minutes) => {
    const pending = await request(site, minutes);
    for (const tab of [options, popup, otherOptions]) await checkActive(site, tab);
    check(
      Date.now() >= pending.start && (await record(site)).end === pending.end,
      site + ' starts automatically after the wait and keeps its deadline'
    );
    return pending;
  };
  const stop = async (active, source) => {
    const { site } = active;
    const before = Date.now();
    await button(site, 'stop', source).click();
    await button(site, 'stop', popup).waitFor({ state: 'hidden' });
    for (const tab of [options, otherOptions]) {
      await tab.locator('#' + site + ' .restriction').waitFor({ state: 'visible' });
      check(
        (await locked(site, tab)) && (await button(site, 'stop', tab).isHidden()),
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
      check(bounds.join(',') === '0,5,1,5', site + ' starts at five with one-minute steps', bounds);
      const field = await duration(site).boundingBox();
      const action = await button(site, 'start').boundingBox();
      check(
        field &&
          action &&
          (field.x + field.width <= action.x || action.x + action.width <= field.x) &&
          field.y < action.y + action.height &&
          action.y < field.y + field.height,
        site + ' displays duration and Start break side by side'
      );
      check(await options.locator('#' + site + ' .track').isHidden(), site + ' starts without progress');
      check(await button(site, 'stop').isHidden(), site + ' initially has no break to end');
      check(await button(site, 'stop', popup).isHidden(), site + ' toolbar starts blocked');
      check(
        (await button(site, 'cancel').isHidden()) && (await button(site, 'cancel', popup).isHidden()),
        site + ' initially has no wait to cancel'
      );
    }

    check(
      (await options
        .locator('#timers input[type="checkbox"], #timers [data-action="choose"], #start')
        .count()) === 0,
      'the dashboard uses only local duration and start controls'
    );
    check(!(await record('instagram')) && !(await record('linkedin')), 'preset values grant no access');
    await options.locator('#instagram .field').click({ position: { x: 15, y: 20 } });
    await options.keyboard.press('3');
    check(
      (await duration('instagram').inputValue()) === '3',
      'clicking the field lets one digit replace the preset'
    );
    check(await button('instagram', 'start').isEnabled(), 'edited minutes leave Start break enabled');
    check(!(await record('instagram')), 'choosing minutes does not start the wait');
    await checkIdle('linkedin');
    await feeds(false, false);
    await duration('instagram').press('Escape');
    await checkIdle('instagram');
    check(!(await record('instagram')), 'Escape undoes the edit without granting access');
    await duration('instagram').fill('3');
    await options.reload();
    for (const site of sites) await checkIdle(site);
    check(!(await record('instagram')), 'reload discards an unconfirmed request');
    await options.locator('nav a[href="#settings"]').click();
    await options.locator('#settings').waitFor({ state: 'visible' });
    await options.locator('nav a[href="#timers"]').click();
    for (const site of sites) await checkIdle(site);
    await duration('instagram').fill('0');
    check(await button('instagram', 'start').isDisabled(), 'zero minutes leaves blocking on');
    await duration('linkedin').fill('2');
    await duration('linkedin').fill('0');

    await request('instagram', 1);
    check(
      (await duration('linkedin').inputValue()) === '0' &&
        (await button('linkedin', 'start').isDisabled()) &&
        !(await record('linkedin')),
      'zero leaves LinkedIn blocked during the Instagram wait'
    );
    const toCancel = await request('linkedin', 2);
    await feeds(false, false);
    await checkToolbar('during both waits');
    await cancel('instagram', popup);
    await checkWaiting('linkedin', options);
    check(
      (await record('linkedin')).start === toCancel.start,
      'cancelling Instagram leaves LinkedIn waiting'
    );
    await cancel('linkedin', options);
    await feeds(false, false);

    // Stagger the two requests so each feed must open on its own schedule.
    await duration('linkedin').fill('2');
    const instagram = await request('instagram', 1);
    check(
      (await duration('linkedin').inputValue()) === '2' && (await button('linkedin', 'start').isEnabled()),
      'requesting Instagram preserves the unsubmitted LinkedIn selection'
    );
    await delay(2500);
    await feeds(false, false);
    const linkedin = await request('linkedin', 5);
    await options.reload();
    for (const site of sites) {
      await checkWaiting(site, options);
      for (const tab of [options, popup]) {
        check(
          /30 min left today/.test(await tab.locator('#' + site + ' .allowance').innerText()),
          site + ' charges no time during the wait'
        );
      }
    }
    await popup.close();
    await options.close();
    await delay(Math.max(0, instagram.start - Date.now() - 800));
    await feeds(false, false);
    await feeds(true, false);
    check(Date.now() >= instagram.start, 'Instagram opens only after the wait with both views closed');
    await feeds(true, true);
    check(Date.now() >= linkedin.start, 'LinkedIn opens automatically after its own wait');
    await linkedIn.goto('https://www.linkedin.com/feed/network/');
    await linkedIn.evaluate(() => {
      document.body.innerHTML =
        '<main><div role="list" data-testid="NetworkFeedListCollection"><div id="liCard">Post</div></div></main>';
    });
    await feeds(true, true);
    await reel.goto(permalink);
    options = await openPage(optionsURL);
    otherOptions = await openPage(optionsURL);
    popup = await openPage(popupURL);
    for (const tab of [options, otherOptions, popup]) {
      for (const site of sites) await checkActive(site, tab);
    }
    await checkToolbar('during active breaks');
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
    await checkIdle('instagram', otherOptions);
    await duration('instagram', otherOptions).fill('3');
    check(
      (await duration('instagram').inputValue()) === '5' && (await button('instagram', 'start').isEnabled()),
      'unsaved duration stays local to one Options tab'
    );
    const restarted = await restartedBreak('instagram', 1);
    const ended = await stop(linkedin, options);
    await feeds(true, false);
    check((await record('instagram')).end === restarted.end, 'Options stop preserves the Instagram deadline');
    await finishCooldown(ended);
    const linkedinAgain = await restartedBreak('linkedin', 5);
    await feeds(true, true);

    // Move both real breaks near their deadlines. No extension UI is open at expiry.
    await reel.goto(permalink);
    await popup.close();
    await otherOptions.close();
    const end = Date.now() + 1800;
    const records = [restarted, linkedinAgain].map((active) => ({
      site: active.site,
      spent: active.spent,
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
    const future = Date.now() + 8000;
    await seed({ site: 'instagram', start: future, end: future + minute, spent: 0 });
    await options.reload();
    await delay(80);
    check(
      (await button('instagram', 'cancel').isHidden()) && (await button('instagram', 'stop').isHidden()),
      'future start without a request timestamp grants no pending or active break'
    );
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
