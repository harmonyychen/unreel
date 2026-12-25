// Run last because Playwright's simulated clock applies to the entire context.
// Use the actual controls for six complete breaks without waiting several hours.
module.exports = async ({ ctx, optionsURL, check }) => {
  const page = await ctx.newPage();
  const minute = 60_000;
  const site = page.locator('#instagram');
  const duration = site.locator('input[type="number"]');
  const waitTime = site.locator('.actions .field .wait-time');
  const start = site.locator('[data-action=start]');
  const cancel = site.locator('[data-action=cancel]');
  const stop = site.locator('[data-action=stop]');
  const locked = async () => (await start.isHidden()) && (await duration.isDisabled());
  const advance = (ms) => page.clock.fastForward(ms);
  const record = () =>
    page.evaluate(async () => (await chrome.storage.local.get('instagramBreak')).instagramBreak);
  const takeBreak = async (minutes = 5) => {
    await site.locator('input[type=number]:enabled').waitFor();
    if (Number(await duration.inputValue()) !== minutes) await duration.fill(String(minutes));
    if (minutes === 1) {
      const preview = site.locator('.partial');
      check(
        (await preview.isVisible()) && /0:30/.test(await preview.innerText()),
        'Options displays the exact 30 seconds left before starting'
      );
    }
    const balance = await site.locator('.allowance').innerText();
    const clickedAt = await page.evaluate(() => Date.now());
    await start.click();
    await cancel.waitFor();
    const pending = await record();
    check(
      pending.requestedAt === clickedAt &&
        pending.start === clickedAt + 10_000 &&
        (await waitTime.isVisible()) &&
        (await waitTime.innerText()) === 'Starts in 10s' &&
        (await site.locator('.state').innerText()).trim() === 'No active break',
      'one click starts a ten-second countdown inside the minutes field'
    );
    await advance(9999);
    check(
      (await cancel.isVisible()) &&
        (await stop.isHidden()) &&
        (await waitTime.innerText()) === 'Starts in 1s' &&
        (await site.locator('.allowance').innerText()) === balance,
      'the last millisecond of waiting is cancellable and free'
    );
    await advance(1);
    await stop.waitFor();
    check(
      (await cancel.isHidden()) && (await waitTime.isHidden()) && (await record()).start === pending.start,
      'break starts automatically at the saved deadline'
    );
    return record();
  };

  try {
    page.setDefaultTimeout(3000);
    await page.clock.install({ time: new Date(2026, 0, 8, 9, 59) });
    await page.clock.pauseAt(new Date(2026, 0, 8, 10));
    await page.goto(optionsURL);
    for (let count = 1; count <= 6; count++) {
      const current = await takeBreak();
      check(
        current.end - current.start === 5 * minute && current.spent === (count - 1) * 5 * minute,
        'five-minute break ' + count + ' uses the correct daily balance'
      );
      await advance(5 * minute);
      await advance(30 * minute - 1);
      check(await locked(), 'no early restart at 29:59.999 after break ' + count);
      await advance(1);
    }
    await page.reload();
    await site
      .locator('.restriction')
      .filter({ hasText: /Daily limit reached/ })
      .waitFor();
    check(await locked(), 'seventh break blocked after cooldown and reload');
    check(
      await page.locator('#linkedin [data-action=start]').isVisible(),
      'LinkedIn still available after six Instagram breaks'
    );

    const midnight = await page.evaluate(() => new Date().setHours(24, 0, 0, 0) - Date.now());
    await advance(midnight - 1);
    check(await locked(), 'daily limit lasts until local midnight');
    await advance(1);
    check(
      (await start.isVisible()) &&
        (await start.isEnabled()) &&
        (await duration.isEnabled()) &&
        (await duration.inputValue()) === '5' &&
        (await cancel.isHidden()),
      'midnight restores the inline five-minute preset without starting a break'
    );

    // An early stop may leave less than a whole minute at the end of the day.
    await advance(60 * minute);
    await page.evaluate(() => {
      const end = Date.now() - 31 * 60_000;
      return chrome.storage.local.set({
        instagramBreak: { site: 'instagram', start: end - 30_000, end, spent: 29 * 60_000 },
      });
    });
    await site.locator('input[type="number"][max="1"]').waitFor({ state: 'attached' });
    const last = await takeBreak(1);
    check(last.end - last.start === 30_000, 'last break capped at the exact 30 seconds remaining');
    await advance(30_000);
    check(await locked(), 'partial last break exhausts the daily limit');
    await require('./options.cjs')({ page, check });
  } finally {
    await page.close();
  }
};
