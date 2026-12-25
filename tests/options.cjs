// Called at the end of the simulated day, with the context clock paused.
module.exports = async ({ page, check }) => {
  const start = (site) => page.locator('#' + site + ' [data-action=start]');
  const cancel = (site) => page.locator('#' + site + ' [data-action=cancel]');
  const active = (site) => page.locator('#' + site + '.running');
  const allowance = (site) => page.locator('#' + site + ' .allowance').innerText();
  const instagram = start('instagram');
  const linkedin = start('linkedin');
  const minute = 60_000;
  const advance = (ms) => page.clock.fastForward(ms);
  const input = (site) => page.locator('#' + site + ' input[type=number]');
  const include = (site) => page.locator('#' + site + ' input[type=checkbox]');
  const read = () => page.evaluate(() => chrome.storage.local.get(null));
  const field = page.locator('#instagram .field');
  const measure = async (action) => {
    const control = await page.locator('#instagram [data-action=' + action + ']').boundingBox();
    const card = await page.locator('#instagram').boundingBox();
    return [control.width, control.height, card.x + card.width - control.x - control.width];
  };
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
  await input('linkedin').fill('2');
  check(await linkedin.isEnabled(), 'an edited duration immediately enables Start break');
  await advance(minute);
  const idle = await read();
  check(
    (await cancel('instagram').isHidden()) &&
      (await cancel('linkedin').isHidden()) &&
      (await instagram.isEnabled()) &&
      (await linkedin.isEnabled()) &&
      idle.instagramBreak.end === before.instagramBreak.end &&
      !idle.linkedinBreak,
    'neither a preset nor typing a duration starts a countdown'
  );
  const buttonSize = await measure('start');
  const initial = await field.boundingBox();
  const action = await instagram.boundingBox();
  check(
    action.x - initial.x - initial.width === 12 && action.height === initial.height && action.y === initial.y,
    'start button and minutes field align with a 12px gap'
  );
  await instagram.click();
  await cancel('instagram').waitFor();
  const waiting = await field.boundingBox();
  check(
    buttonSize.join() === (await measure('cancel')).join() &&
      initial.width === waiting.width &&
      initial.x === waiting.x,
    'cancel preserves the button and field geometry'
  );
  const scheduled = (await read()).instagramBreak;
  await advance(4000);
  await navigate('settings');
  await navigate('timers');
  await page.reload();
  await cancel('instagram').waitFor();
  check(
    (await read()).instagramBreak.start === scheduled.start &&
      /Starts in 6s/.test(await page.locator('#instagram .state').innerText()),
    'navigation and reload preserve the preset countdown and its original deadline'
  );
  await input('linkedin').fill('2');
  await linkedin.click();
  await cancel('linkedin').waitFor();
  await advance(5999);
  check(
    (await cancel('instagram').isVisible()) &&
      (await cancel('linkedin').isVisible()) &&
      (await active('instagram').isHidden()) &&
      (await active('linkedin').isHidden()),
    'neither site starts before its own deadline'
  );
  await advance(1);
  await active('instagram').waitFor();
  check(
    buttonSize.join() === (await measure('stop')).join(),
    'end break keeps the same button size and right inset'
  );
  await advance(3999);
  check(
    (await cancel('linkedin').isVisible()) &&
      (await active('linkedin').isHidden()) &&
      (await allowance('linkedin')) === '30 min left today',
    'edited duration is still pending and free at 9,999 ms with Instagram active'
  );
  await advance(1);
  await active('linkedin').waitFor();
  const { instagramBreak, linkedinBreak } = await read();
  check(
    instagramBreak.start === scheduled.start &&
      instagramBreak.start - instagramBreak.requestedAt === 10_000 &&
      linkedinBreak.start - linkedinBreak.requestedAt === 10_000 &&
      linkedinBreak.start - instagramBreak.start === 4000 &&
      instagramBreak.end - instagramBreak.start === 4 * minute &&
      linkedinBreak.end - linkedinBreak.start === 2 * minute,
    'both cards start automatically with their own requested durations'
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
  const remaining = await allowance('instagram');
  await instagram.click();
  await cancel('instagram').waitFor();
  await advance(9999);
  await cancel('instagram').click();
  await instagram.waitFor();
  await advance(1);
  check(
    (await allowance('instagram')) === remaining &&
      (await active('instagram').isHidden()) &&
      (await page.locator('#instagram .restriction').isHidden()) &&
      (await cancel('instagram').isHidden()),
    'cancelling just before the deadline preserves prior usage without a cooldown'
  );
  await input('instagram').fill('6');
  check(
    (await instagram.isDisabled()) && (await input('instagram').getAttribute('aria-invalid')) === 'true',
    'inline duration rejects a six-minute break'
  );
  await input('instagram').fill('1');
  await instagram.click();
  await cancel('instagram').waitFor();
  await advance(10_000);
  await active('instagram').waitFor();
  check(
    (await read()).instagramBreak.spent === 4 * minute,
    'the replacement break charges no time for the cancelled countdown'
  );
  check((await read()).linkedinBreak.end === linkedinBreak.end, 'unselected saved duration stays blocked');
  await advance(55_000);
  await input('linkedin').fill('3');
  await linkedin.click();
  await cancel('linkedin').waitFor();
  await advance(5000);
  await page.locator('#instagram .restriction').waitFor();
  check(await cancel('linkedin').isVisible(), 'expiry on one site preserves the wait on the other');
  await advance(5000);
  await active('linkedin').waitFor();
  check(await page.locator('#instagram .restriction').isVisible(), 'other site stays in cooldown');
};
