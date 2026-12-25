// Called at the end of the simulated day, with the context clock paused.
module.exports = async ({ page, check }) => {
  const start = (site) => page.locator('#' + site + ' [data-action=start]');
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
    (await instagram.isEnabled()) &&
      (await linkedin.isEnabled()) &&
      idle.instagramBreak.end === before.instagramBreak.end &&
      !idle.linkedinBreak,
    'editing a duration leaves both sites blocked until Start break is clicked',
  );
  const buttonPlacement = await measure('start');
  const cardHeight = (await card.boundingBox()).height;
  const initial = await field.boundingBox();
  const checkRow = async (phase) => {
    const button = await instagram.boundingBox();
    const box = await field.boundingBox();
    check(
      (await card.boundingBox()).height === cardHeight &&
        buttonPlacement.join() === (await measure('start')).join() &&
        initial.width === box.width &&
        initial.x === box.x &&
        button.x - box.x - box.width === 12 &&
        button.height === box.height &&
        button.y === box.y,
      phase + ' keeps the card height and aligns the controls with a 12px gap',
    );
  };
  await checkRow('Idle');
  const clickedAt = await page.evaluate(() => Date.now());
  await instagram.click();
  await active('instagram').waitFor();
  const first = (await read()).instagramBreak;
  check(
    first.start === clickedAt &&
      first.end === clickedAt + 4 * minute &&
      (await field.isHidden()) &&
      (await card.locator('output').innerText()) === '4:00' &&
      (await card.locator('.state').innerText()).trim() === 'On break',
    'the edited duration starts immediately and replaces the input with the running timer',
  );
  check(
    (await card.boundingBox()).height === cardHeight &&
      buttonPlacement.join() === (await measure('stop')).join(),
    'the active card keeps its height and End break stays aligned with Start break',
  );
  await advance(4000);
  await navigate('settings');
  await navigate('timers');
  await page.reload();
  await active('instagram').waitFor();
  check(
    (await read()).instagramBreak.end === first.end &&
      (await card.locator('output').innerText()) === '3:56' &&
      (await allowance('instagram')) === '11m 56s left today',
    'navigation and reload preserve the deadline and charge the first four seconds',
  );
  await input('linkedin').fill('2');
  await linkedin.click();
  await active('linkedin').waitFor();
  const { instagramBreak, linkedinBreak } = await read();
  check(
    instagramBreak.start === first.start &&
      instagramBreak.end === first.end &&
      linkedinBreak.start === clickedAt + 4000 &&
      linkedinBreak.end - linkedinBreak.start === 2 * minute &&
      (await page.locator('#linkedin output').innerText()) === '2:00',
    'LinkedIn starts immediately while Instagram keeps its original timer',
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
  await checkRow('After cooldown');
  check(
    (await input('instagram').isEnabled()) &&
      (await field.innerText()).trim() === 'min' &&
      (await allowance('instagram')) === '8 min left today',
    'the editable minutes field returns after cooldown with prior usage preserved',
  );
  await input('instagram').fill('6');
  check(
    (await instagram.isDisabled()) && (await input('instagram').getAttribute('aria-invalid')) === 'true',
    'inline duration rejects a six-minute break',
  );
  await input('instagram').fill('1');
  await instagram.click();
  await active('instagram').waitFor();
  check(
    (await read()).instagramBreak.spent === 4 * minute,
    'the next break starts with four minutes already spent',
  );
  check((await read()).linkedinBreak.end === linkedinBreak.end, 'an Instagram break leaves LinkedIn alone');
  await advance(55_000);
  await input('linkedin').fill('3');
  await linkedin.click();
  await active('linkedin').waitFor();
  await advance(5000);
  await page.locator('#instagram .restriction').waitFor();
  check(
    (await active('linkedin').isVisible()) &&
      (await page.locator('#linkedin output').innerText()) === '2:55',
    'Instagram enters cooldown while LinkedIn continues uninterrupted',
  );

  // LinkedIn has used two minutes already. A three-minute cap leaves one minute
  // for the active break, including the thirty seconds that just elapsed.
  await advance(25_000);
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
      .filter({ hasText: /Request your next break in/ })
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

  // A stop during the first second must count as an early end everywhere.
  const other = await page.context().newPage();
  try {
    other.setDefaultTimeout(3000);
    await other.goto(page.url());
    await other.locator('#linkedin [data-action=start]').waitFor();
    await linkedin.click();
    const stop = other.locator('#linkedin [data-action=stop]');
    await stop.waitFor();
    await advance(500);
    await stop.click();
    for (const tab of [page, other]) {
      await tab.locator('#linkedin .restriction').filter({ hasText: /30:00/ }).waitFor();
    }
    const ended = (await read()).linkedinBreak;
    check(
      ended.end - ended.start === 500 &&
        (await linkedin.isHidden()) &&
        (await stop.isHidden()),
      'ending a break in another tab after half a second records usage and starts cooldown in both tabs',
    );
  } finally {
    await other.close();
  }
};
