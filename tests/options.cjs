// Called at the end of the simulated day, with the context clock paused.
module.exports = async ({ page, check }) => {
  const start = (site) => page.locator('#' + site + ' [data-action=start]');
  const instagram = start('instagram');
  const linkedin = start('linkedin');
  const minute = 60_000;
  const advance = (ms) => page.clock.fastForward(ms);
  const input = (site) => page.locator('#' + site + ' input[type=number]');
  const include = (site) => page.locator('#' + site + ' input[type=checkbox]');
  const read = () => page.evaluate(() => chrome.storage.local.get(null));
  const navigate = async (view) => {
    await page.locator('a[href="#' + view + '"]').click();
    await page.locator('#' + view).waitFor();
    check(
      (await page.locator('a[aria-current=page]').getAttribute('href')) === '#' + view,
      'sidebar selects ' + view
    );
  };

  await navigate('settings');
  const before = await read();
  await input('default-instagram').fill('6');
  await page.locator('#save').click();
  check(!(await read()).breakDefaults, 'cannot save a duration over the five-minute limit');
  await input('default-instagram').fill('4');
  await input('default-linkedin').fill('2');
  await include('default-linkedin').uncheck();
  await page.locator('#save').click();
  await page.getByText('Settings saved').waitFor();
  const saved = await read();
  check(
    saved.instagramBreak.end === before.instagramBreak.end &&
      saved.instagramBreak.spent === before.instagramBreak.spent &&
      !saved.linkedinBreak,
    'saving defaults neither starts a break nor resets daily usage'
  );
  await navigate('timers');
  check(
    await page.locator('#instagram .restriction').isVisible(),
    'a saved duration cannot override the daily limit'
  );

  await advance(minute * 24 * 60);
  await page.reload();
  await instagram.waitFor();
  await linkedin.waitFor();
  check(
    (await input('instagram').inputValue()) === '4' &&
      (await input('linkedin').inputValue()) === '0' &&
      (await instagram.isEnabled()) &&
      (await linkedin.isDisabled()),
    'saved duration prefills only the opted-in site after reload'
  );
  await advance(60_000);
  await instagram.click();
  check(
    (await instagram.isDisabled()) && (await read()).instagramBreak.end === before.instagramBreak.end,
    'even prefilled durations require an intentional ten-second wait'
  );
  await advance(9999);
  check(await instagram.isDisabled(), 'defaults do not shorten the wait');
  await input('linkedin').fill('2');
  await advance(1);
  check((await instagram.isEnabled()) && (await linkedin.isDisabled()), 'waits run independently');
  await advance(9998);
  check(await linkedin.isDisabled(), 'LinkedIn waits the full ten seconds after input');
  await advance(1);
  check((await linkedin.isEnabled()) && !(await read()).linkedinBreak, 'both sites still need confirmation');
  await instagram.click();
  await page.locator('#instagram.running').waitFor();
  check(
    !(await read()).linkedinBreak && (await linkedin.isEnabled()),
    'confirming one leaves the other ready'
  );
  await linkedin.click();
  await page.locator('#linkedin.running').waitFor();
  const { instagramBreak, linkedinBreak } = await read();
  check(
    instagramBreak.end - instagramBreak.start === 4 * minute &&
      linkedinBreak.end - linkedinBreak.start === 2 * minute,
    'both cards apply the independently confirmed durations'
  );
  await advance(minute);
  const progress = await page.locator('#linkedin progress').evaluate((el) => el.position);
  check(
    progress === 0.5 && (await page.locator('#linkedin output').innerText()) === '1:00',
    'progress measures elapsed time against the chosen duration'
  );
  await advance(minute);
  await page.locator('#linkedin .restriction').waitFor();
  check(await page.locator('#instagram.running').isVisible(), 'shorter break expires independently');

  await advance(35 * minute);
  await input('instagram').fill('6');
  check(
    (await instagram.isDisabled()) && (await input('instagram').getAttribute('aria-invalid')) === 'true',
    'inline duration rejects a six-minute break'
  );
  await input('instagram').fill('1');
  await advance(10_000);
  await instagram.click();
  await page.locator('#instagram.running').waitFor();
  check((await read()).linkedinBreak.end === linkedinBreak.end, 'unselected saved duration stays blocked');
  await advance(55_000);
  await input('linkedin').fill('3');
  await advance(5000);
  await page.locator('#instagram .restriction').waitFor();
  await advance(5000);
  check(await linkedin.isEnabled(), 'expiry on one site preserves the wait on the other');
  await linkedin.click();
  await page.locator('#linkedin.running').waitFor();
  check(await page.locator('#instagram .restriction').isVisible(), 'other site stays in cooldown');
};
