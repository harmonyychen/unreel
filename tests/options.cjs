// Called at the end of the simulated day, with the context clock paused.
module.exports = async ({ page, check }) => {
  const start = page.locator('#start');
  const choose = (site) => page.locator('#' + site + ' [data-action=choose]');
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
  await input('default-instagram').fill('5');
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
  await choose('instagram').waitFor();
  await choose('linkedin').waitFor();
  check(
    (await start.isHidden()) && (await input('instagram').isHidden()) && (await input('linkedin').isHidden()),
    'saved defaults still open directly on both timer cards'
  );
  check(
    (await input('instagram').inputValue()) === '5' &&
      (await input('linkedin').inputValue()) === '2' &&
      (await include('instagram').isChecked()) &&
      !(await include('linkedin').isChecked()),
    'independent default durations and selection survive reload'
  );
  await advance(60_000);
  await choose('instagram').click();
  check(await choose('linkedin').isVisible(), 'starting one request leaves the other site on its main card');
  check(
    (await start.isDisabled()) && (await read()).instagramBreak.end === before.instagramBreak.end,
    'even prefilled durations require an intentional ten-second wait'
  );
  await advance(9999);
  check(await start.isDisabled(), 'defaults do not shorten the wait');
  await choose('linkedin').click();
  await include('linkedin').check();
  await advance(9999);
  check(await start.isDisabled(), 'including a second site restarts the wait');
  await advance(1);
  check((await start.isEnabled()) && !(await read()).linkedinBreak, 'both sites still need confirmation');
  await start.click();
  await page.locator('#instagram.running').waitFor();
  await page.locator('#linkedin.running').waitFor();
  const { instagramBreak, linkedinBreak } = await read();
  check(
    instagramBreak.end - instagramBreak.start === 5 * minute &&
      linkedinBreak.end - linkedinBreak.start === 2 * minute,
    'Start now applies the two selected durations'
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
  await choose('instagram').click();
  await input('instagram').fill('6');
  check(
    (await start.isDisabled()) && (await input('instagram').getAttribute('aria-invalid')) === 'true',
    'inline duration rejects a six-minute break'
  );
  await input('instagram').fill('1');
  await advance(10_000);
  await start.click();
  await page.locator('#instagram.running').waitFor();
  check((await read()).linkedinBreak.end === linkedinBreak.end, 'unselected saved duration stays blocked');
  await advance(55_000);
  await page.locator('#linkedin [data-action=choose]').click();
  await input('linkedin').fill('3');
  await advance(5000);
  await page.locator('#instagram .restriction').waitFor();
  await advance(5000);
  check(await start.isEnabled(), 'expiry on one site preserves the wait on the other');
  await start.click();
  await page.locator('#linkedin.running').waitFor();
  check(await page.locator('#instagram .restriction').isVisible(), 'other site stays in cooldown');
};
