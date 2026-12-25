// Shared only by the toolbar and Options. No timer runs in the background.
const Breaks = (() => {
  'use strict';

  const { key, read, observe, status, dailyMs } = UnreelTimers;
  const error = document.querySelector('#error');

  const sites = { instagram: 'Instagram Reels', linkedin: 'LinkedIn' };

  function card(site, template, container, id = site) {
    const section = document.querySelector(template).content.firstElementChild.cloneNode(true);
    section.dataset.site = site;
    section.id = id;
    const title = section.querySelector('h2');
    title.id = id + '-label';
    title.querySelector('img').src = 'icons/' + site + '.svg';
    title.append(sites[site]);
    section.setAttribute('aria-labelledby', title.id);
    document.querySelector(container).append(section);
    return section;
  }

  function clock(ms, compact = false) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const pad = n => String(n).padStart(2, '0');
    const minutes = Math.floor(seconds / 60);
    return (compact ? minutes : pad(minutes)) + ':' + pad(seconds % 60);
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

  function showStatus(section, text) {
    const label = section.querySelector('.state span');
    if (text !== label.textContent) label.textContent = text;
  }

  function watch(section, render) {
    const site = section.id;
    const name = section.querySelector('h2').textContent.trim();
    const cancel = section.querySelector('[data-action="cancel"]');
    const stop = section.querySelector('[data-action="stop"]');
    const allowance = section.querySelector('.allowance');
    const restriction = section.querySelector('.restriction');
    let timer, started;

    cancel.setAttribute('aria-label', 'Cancel countdown for ' + name);
    cancel.addEventListener('click', () => {
      const expected = started;
      update(site, (record, state, now) => {
        if (!state.pending || record.start !== expected) return;
        // Retain today's balance without charging a break or a cooldown.
        return { site, start: now, end: now, spent: dailyMs - state.remaining, cancelled: true };
      });
    });
    stop.setAttribute('aria-label', 'End break for ' + name);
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
      const { remaining, pending, active, cooldownUntil, invalid } = state;
      started = record?.start;
      cancel.hidden = !pending;
      stop.hidden = !active;
      section.classList.toggle('waiting', !!pending);
      if (pending) showStatus(section, 'Starts in ' + Math.ceil((record.start - now) / 1000) + 's');
      section.classList.toggle('running', active);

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
      const until = pending ? record.start : active ? record.end : remaining && cooldownUntil;
      const delay = until ? Math.min(1000, until - now) : midnight - now;
      timer = setTimeout(() => paint(record), Math.min(delay, midnight - now));
    }
    return observe(site, paint);
  }

  return { sites, card, clock, showStatus, update, watch };
})();
