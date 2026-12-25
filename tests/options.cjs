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
  const limit = (site) => page.locator('#limit-' + site);
  const save = page.locator('#save');
  const savedIcon = page.locator('#save + #saved[role=status] svg[aria-hidden=true]');
  const saveLimits = async (ig, li) => {
    await limit('instagram').fill(String(ig));
    await limit('linkedin').fill(String(li));
    await save.click();
    await savedIcon.waitFor();
  };
  const read = () => page.evaluate(() => chrome.storage.local.get(null));
  const card = page.locator('#instagram');
  const field = card.locator('.actions .field');
  const waitTime = field.locator('.wait-time');
  const measure = async (action) => {
    const control = await card.locator('[data-action=' + action + ']').boundingBox();
    const box = await card.boundingBox();
    return [
      control.width,
      control.height,
      box.x + box.width - control.x - control.width,
      box.y + box.height - control.y - control.height,
    ];
  };
  const navigate = async (view) => {
    await page.locator('a[href="#' + view + '"]').click();
    await page.locator('#' + view).waitFor();
    check(
      (await page.locator('a[aria-current=page]').getAttribute('href')) === '#' + view,
      'sidebar selects ' + view,
    );
  };

  check(
    (await start('reddit').isHidden()) && (await start('x').isHidden()),
    'Reddit and X have no timers before they are added',
  );
  await navigate('settings');
  const before = await read();
  const originalButton = await save.boundingBox();
  check(await savedIcon.isHidden(), 'settings opens without a success checkmark');
  const platforms = await page
    .locator('#platforms [data-site]')
    .evaluateAll((rows) => rows.map((row) => row.dataset.site));
  const switches = page.locator('#settings :is(input[type=checkbox], [role=switch])');
  check(
    platforms.join() === 'instagram,linkedin' &&
      (await limit('instagram').inputValue()) === '30' &&
      (await limit('linkedin').inputValue()) === '30' &&
      (await page.locator('#websites [data-site]').count()) === 0 &&
      (await switches.count()) === 0,
    'only Instagram and LinkedIn have default 30-minute limits and Settings has no switches',
  );
  for (const invalid of ['31', '-1', '1.5']) {
    await limit('instagram').fill(invalid);
    if (await save.isEnabled()) await save.click();
    check(
      !(await read()).dailyLimits && (await savedIcon.isHidden()),
      'cannot save an invalid daily limit of ' + invalid,
    );
  }
  await saveLimits(12, 8);
  const savedButton = await save.boundingBox();
  check(
    (await save.innerText()) === 'Save settings' &&
      originalButton.width === savedButton.width && originalButton.height === savedButton.height &&
      (await page.locator('#saved span').evaluate((el) => {
        const style = getComputedStyle(el);
        return el.textContent.trim() === 'Settings saved' && style.display !== 'none' &&
          style.visibility === 'visible' && (style.clipPath !== 'none' || style.clip !== 'auto');
      })),
    'the checkmark leaves Save settings unchanged and keeps the clipped success message accessible',
  );
  const saved = await read();
  check(
    saved.dailyLimits.instagram === 12 &&
      saved.dailyLimits.linkedin === 8 &&
      saved.instagramBreak.end === before.instagramBreak.end &&
      saved.instagramBreak.spent === before.instagramBreak.spent &&
      !saved.linkedinBreak,
    'saving separate limits neither starts a break nor resets daily usage',
  );
  await navigate('timers');
  check(
    await page.locator('#instagram .restriction').isVisible(),
    'lowering the limit below time already spent leaves Instagram blocked',
  );

  await advance(minute * 24 * 60);
  await page.reload();
  await instagram.waitFor();
  await linkedin.waitFor();
  check(
    (await allowance('instagram')) === '12 min left today' &&
      (await allowance('linkedin')) === '8 min left today' &&
      (await input('instagram').inputValue()) === '5' &&
      (await input('linkedin').inputValue()) === '5' &&
      (await instagram.isEnabled()) &&
      (await linkedin.isEnabled()),
    'daily limits survive a new day and reload independently of the five-minute break fields',
  );
  await input('instagram').fill('4');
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
    'neither a preset nor typing a duration starts a countdown',
  );
  const buttonPlacement = await measure('start');
  const cardHeight = (await card.boundingBox()).height;
  const initial = await field.boundingBox();
  const checkRow = async (action, phase) => {
    const button = await card.locator('[data-action=' + action + ']').boundingBox();
    const box = await field.boundingBox();
    check(
      (await card.boundingBox()).height === cardHeight &&
        buttonPlacement.join() === (await measure(action)).join() &&
        initial.width === box.width &&
        initial.x === box.x &&
        button.x - box.x - box.width === 12 &&
        button.height === box.height &&
        button.y === box.y,
      phase + ' keeps the card height and aligns the controls with a 12px gap',
    );
  };
  await checkRow('start', 'Idle');
  await instagram.click();
  await cancel('instagram').waitFor();
  await checkRow('cancel', 'Countdown');
  check(
    (await waitTime.isVisible()) &&
      (await field.innerText()).trim() === 'Starts in 10s' &&
      (await input('instagram').isHidden()) &&
      (await input('instagram').isDisabled()) &&
      (await card.locator('.state').innerText()).trim() === 'No active break',
    'the countdown replaces the duration and unit without changing the badge',
  );
  const scheduled = (await read()).instagramBreak;
  await advance(4000);
  await navigate('settings');
  await navigate('timers');
  await page.reload();
  await cancel('instagram').waitFor();
  await checkRow('cancel', 'Reload during the wait');
  check(
    (await read()).instagramBreak.start === scheduled.start &&
      (await waitTime.isVisible()) &&
      (await field.innerText()).trim() === 'Starts in 6s' &&
      (await card.locator('.state').innerText()).trim() === 'No active break',
    'navigation and reload preserve the inline countdown and its original deadline',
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
    'neither site starts before its own deadline',
  );
  await advance(1);
  await active('instagram').waitFor();
  check(
    (await waitTime.isHidden()) && (await card.boundingBox()).height === cardHeight &&
      buttonPlacement.join() === (await measure('stop')).join(),
    'the active card stays the same height and End break stays aligned with Cancel',
  );
  await advance(3999);
  check(
    (await cancel('linkedin').isVisible()) &&
      (await active('linkedin').isHidden()) &&
      (await allowance('linkedin')) === '8 min left today',
    'edited duration is still pending and free at 9,999 ms with Instagram active',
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
    'both cards start automatically with their own requested durations',
  );
  await advance(minute);
  const progress = await page.locator('#linkedin progress').evaluate((el) => el.position);
  check(
    progress === 0.5 && (await page.locator('#linkedin output').innerText()) === '1:00',
    'progress measures elapsed time against the chosen duration',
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
  await checkRow('start', 'Cancellation');
  check(
    (await waitTime.isHidden()) &&
      (await input('instagram').isVisible()) &&
      (await input('instagram').isEnabled()) &&
      (await field.innerText()).trim() === 'min',
    'cancelling restores the editable minutes field and its unit',
  );
  check(
    (await allowance('instagram')) === remaining &&
      (await active('instagram').isHidden()) &&
      (await page.locator('#instagram .restriction').isHidden()) &&
      (await cancel('instagram').isHidden()),
    'cancelling just before the deadline preserves prior usage without a cooldown',
  );
  await input('instagram').fill('6');
  check(
    (await instagram.isDisabled()) && (await input('instagram').getAttribute('aria-invalid')) === 'true',
    'inline duration rejects a six-minute break',
  );
  await input('instagram').fill('1');
  await instagram.click();
  await cancel('instagram').waitFor();
  await advance(10_000);
  await active('instagram').waitFor();
  check(
    (await read()).instagramBreak.spent === 4 * minute,
    'the replacement break charges no time for the cancelled countdown',
  );
  check((await read()).linkedinBreak.end === linkedinBreak.end, 'an Instagram break leaves LinkedIn alone');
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

  // LinkedIn has used two minutes already. A three-minute cap leaves one minute
  // for the active break, including the thirty seconds that just elapsed.
  await advance(30_000);
  await navigate('settings');
  await saveLimits(0, 3);
  await navigate('timers');
  check(
    (await instagram.isHidden()) && (await allowance('instagram')) === '0 min left today',
    'a zero daily limit leaves no time available',
  );
  await advance(29_999);
  check(await active('linkedin').isVisible(), 'a reduced cap still allows the final millisecond');
  await advance(1);
  await page.locator('#linkedin .restriction').waitFor();
  check(
    (await active('linkedin').isHidden()) && (await allowance('linkedin')) === '0 min left today',
    'the reduced daily limit cuts the active break short at three minutes total',
  );
  await navigate('settings');
  await saveLimits(30, 30);
  await navigate('timers');
  await page.reload();
  for (const [site, left] of [
    ['instagram', 25],
    ['linkedin', 27],
  ]) {
    await page
      .locator('#' + site + ' .restriction')
      .filter({ hasText: /Request you next break in/ })
      .waitFor();
    check(
      (await start(site).isHidden()) && (await allowance(site)) === left + ' min left today',
      'raising the ' + site + ' limit preserves usage and cooldown after reload',
    );
  }
  await advance(30 * minute - 1);
  check(await linkedin.isHidden(), 'the shortened break still has a full cooldown');
  await advance(1);
  check(
    (await linkedin.isVisible()) &&
      (await linkedin.isEnabled()) &&
      (await allowance('linkedin')) === '27 min left today',
    'the shortened break cooldown expires exactly 30 minutes after the cap was reached',
  );
  await navigate('settings');
  await saveLimits(0, 30);
  await navigate('timers');
  await advance(24 * 60 * minute);
  check(
    (await instagram.isHidden()) &&
      (await allowance('instagram')) === '0 min left today' &&
      (await linkedin.isVisible()) &&
      (await allowance('linkedin')) === '30 min left today',
    'zero blocks breaks even after midnight without reducing the other site’s budget',
  );
};
