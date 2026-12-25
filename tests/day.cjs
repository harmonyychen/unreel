// Run last because Playwright's simulated clock applies to the entire context.
// Use the actual controls for six complete breaks without waiting several hours.
module.exports = async ({ ctx, optionsURL, check }) => {
  const page = await ctx.newPage();
  const minute = 60_000;
  const site = page.locator('#instagram');
  const slider = site.locator('input');
  const start = site.locator('[data-action="start"]');
  const advance = (ms) => page.clock.fastForward(ms);
  const record = () =>
    page.evaluate(async () => (await chrome.storage.local.get('instagramBreak')).instagramBreak);
  const takeBreak = async () => {
    await site.locator('input:enabled').waitFor();
    await slider.press('End');
    await advance(10_000);
    await start.click();
    await site.locator('[data-action="stop"]').waitFor();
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
      check(await slider.isDisabled(), 'no early restart at 29:59.999 after break ' + count);
      await advance(1);
    }
    await page.reload();
    await site
      .locator('.restriction')
      .filter({ hasText: /Daily limit reached/ })
      .waitFor();
    check(
      (await slider.isDisabled()) && (await start.isDisabled()),
      'seventh break blocked after cooldown and reload'
    );
    check(
      await page.locator('#linkedin input').isEnabled(),
      'LinkedIn still available after six Instagram breaks'
    );

    const midnight = await page.evaluate(() => new Date().setHours(24, 0, 0, 0) - Date.now());
    await advance(midnight - 1);
    check(await slider.isDisabled(), 'daily limit lasts until local midnight');
    await advance(1);
    check(
      (await slider.isEnabled()) && (await slider.inputValue()) === '0',
      'midnight restores the slider at zero'
    );

    // An early stop may leave less than a whole minute at the end of the day.
    await advance(60 * minute);
    await page.evaluate(() => {
      const end = Date.now() - 31 * 60_000;
      return chrome.storage.local.set({
        instagramBreak: { site: 'instagram', start: end - 30_000, end, spent: 29 * 60_000 },
      });
    });
    await site.locator('input[max="1"]').waitFor();
    const last = await takeBreak();
    check(last.end - last.start === 30_000, 'last break capped at the exact 30 seconds remaining');
    await advance(30_000);
    check(await slider.isDisabled(), 'partial last break exhausts the daily limit');
  } finally {
    await page.close();
  }
};
