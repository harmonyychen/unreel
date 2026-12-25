// Shared only by the toolbar and Options. No timer runs in the background.
const Breaks = (() => {
  'use strict';

  const { minute, key, read, observe, status } = UnreelTimers;
  const error = document.querySelector('#error');

  function clock(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const pad = n => String(n).padStart(2, '0');
    return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
  }

  // Serialize writes per site across Options tabs and toolbar windows.
  // Always check the latest record after acquiring the lock.
  async function update(site, change) {
    error.hidden = true;
    try {
      return await navigator.locks.request(key(site), async () => {
        const record = await read(site);
        const now = Date.now();
        const next = change(record, status(record, now), now);
        if (!next) return false;
        await chrome.storage.local.set({ [key(site)]: next });
        return true;
      });
    } catch {
      error.hidden = false;
      return false;
    }
  }

  function watch(section, render) {
    const site = section.id;
    const name = section.querySelector('h2').textContent.trim();
    const stop = section.querySelector('[data-action="stop"]');
    const label = section.querySelector('.state span');
    const allowance = section.querySelector('.allowance');
    const restriction = section.querySelector('.restriction');
    let timer, started;

    stop.setAttribute('aria-label', 'Block ' + name + ' now');
    stop.addEventListener('click', () => {
      const expected = started;
      update(site, (record, state, now) => {
        // An old popup must not end a newer break or restart a cooldown.
        if (state.active && record.start === expected) return { ...record, end: now };
      });
    });

    function paint(record) {
      clearTimeout(timer);
      const now = Date.now();
      const state = status(record, now);
      const { remaining, active, cooldownUntil, invalid } = state;
      started = record?.start;
      stop.hidden = !active;
      section.classList.toggle('running', active);
      const text = active ? 'On break' : 'Blocked';
      if (text !== label.textContent) label.textContent = text;

      const seconds = Math.ceil(remaining / 1000);
      const left = seconds % 60 ? Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's' : seconds / 60 + ' min';
      allowance.textContent = invalid ? '' : left + ' left today';
      restriction.hidden = !cooldownUntil && remaining > 0;
      if (invalid) restriction.textContent = 'Can’t verify break time. Blocking is on.';
      else if (!remaining) {
        restriction.textContent = 'Daily limit reached. Time resets at midnight.';
      } else if (cooldownUntil) {
        if (!restriction.firstElementChild) {
          restriction.replaceChildren('Cooldown ends in ', document.createElement('span'));
        }
        restriction.firstElementChild.textContent = clock(cooldownUntil - now);
      } else restriction.textContent = '';
      render(state, record, now);

      const midnight = new Date(now).setHours(24, 0, 0, 0);
      const until = active ? record.end : remaining && cooldownUntil;
      const delay = until ? Math.min(1000, until - now) : midnight - now;
      timer = setTimeout(() => paint(record), Math.min(delay, midnight - now));
    }
    return observe(site, paint);
  }

  return { clock, update, watch };
})();
