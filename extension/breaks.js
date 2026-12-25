// Shared only by the toolbar and Options. No timer runs in the background.
const Breaks = (() => {
  'use strict';

  const { key, observe, status, dailyMs, minute } = UnreelTimers;
  const error = document.querySelector('#error');

  const sites = { instagram: 'Instagram Reels', linkedin: 'LinkedIn Posts', reddit: 'Reddit', x: 'X' };
  const defaults = { instagram: dailyMs / minute, linkedin: dailyMs / minute };
  const optional = limits => Object.keys(limits).filter(site => !Object.hasOwn(defaults, site));
  const lock = action => navigator.locks.request('unreel-changes', action);
  let limits = defaults;

  // Keep usage separate from the chosen cap. Reducing it below spent time
  // must not erase any of the minutes already used today.
  function budget(site, record, now, values = limits) {
    const cap = values[site];
    const limit = Number.isInteger(cap) && cap >= 0 && cap <= dailyMs / minute ? cap * minute : 0;
    const state = status(record === undefined || record?.site === site ? record : null, now);
    const used = dailyMs - state.remaining;
    return { ...state, limit, used, remaining: Math.max(0, limit - used) };
  }

  function cancelled(site, state, now) {
    return { site, start: now, end: now, spent: state.used, cancelled: true };
  }

  // Write shortened deadlines with the limits so all content scripts see
  // the same boundaries, even when the Options page is closed right away.
  async function saveLimits(dailyLimits, previous) {
    const stored = await chrome.storage.local.get(Object.keys(previous).map(key));
    const now = Date.now();
    const changes = { dailyLimits };
    for (const site of Object.keys(previous)) {
      const record = stored[key(site)];
      if (!record || previous[site] === dailyLimits[site]) continue;
      const state = budget(site, record, now, dailyLimits);
      if (state.pending && !state.remaining) {
        changes[key(site)] = cancelled(site, state, now);
      } else if (state.pending || state.active) {
        const end = Math.max(now, record.start) + state.remaining;
        if (end < record.end) changes[key(site)] = { ...record, end };
      }
    }
    await chrome.storage.local.set(changes);
  }

  // Settings changes also apply to an open popup or second Options tab.
  function bind(create, settingsChanged = () => {}) {
    const cards = new Map();
    let revision = 0;
    async function sync() {
      const request = ++revision;
      try {
        const { dailyLimits, breakDefaults } = await chrome.storage.local.get(['dailyLimits', 'breakDefaults']);
        if (request !== revision) return;
        limits = { ...defaults, ...dailyLimits };
        for (const [site, card] of cards) {
          if (Object.hasOwn(limits, site)) continue;
          card.controller.abort();
          card.section.remove();
          cards.delete(site);
        }
        // Chrome can return stored keys alphabetically. Keep the built-ins in
        // the same order as Settings, including when re-enabling a site.
        const ordered = Object.keys(sites).filter(site => Object.hasOwn(limits, site));
        ordered.push(...Object.keys(limits).filter(site => !Object.hasOwn(sites, site)).sort());
        for (const site of ordered) {
          if (cards.has(site)) {
            cards.get(site).refresh();
            continue;
          }
          const controller = new AbortController();
          const card = create(site, controller.signal, breakDefaults?.[site]);
          cards.set(site, { ...card, controller });
        }
        const container = cards.get('instagram').section.parentNode;
        ordered.forEach((site, index) => {
          const { section } = cards.get(site);
          if (container.children[index] !== section) container.insertBefore(section, container.children[index]);
        });
        settingsChanged(limits);
      } catch {
        error.hidden = false;
      }
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.dailyLimits) sync();
    });
    sync();
    return cards;
  }

  function card(site, template, container) {
    const id = site.includes('.') ? 'custom:' + site : site;
    const section = document.querySelector(template).content.firstElementChild.cloneNode(true);
    section.dataset.site = site;
    section.id = id;
    const title = section.querySelector('h2');
    title.id = id + '-label';
    if (Object.hasOwn(sites, site)) {
      title.querySelector('img').src = 'icons/' + site + '.svg';
      title.append(sites[site]);
    } else {
      title.querySelector('.tile').dataset.initial = site[0].toUpperCase();
      title.append(site);
    }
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

  // Serialize timer and daily limit writes across Options tabs and toolbar windows.
  // Always check the latest record after acquiring the lock.
  async function update(site, change) {
    error.hidden = true;
    try {
      return await lock(async () => {
        const stored = await chrome.storage.local.get([key(site), 'dailyLimits']);
        const record = stored[key(site)];
        const now = Date.now();
        const values = { ...defaults, ...stored.dailyLimits };
        if (!Object.hasOwn(values, site)) return false;
        const next = change(record, budget(site, record, now, values), now);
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

  function watch(section, render, signal) {
    const site = section.dataset.site;
    const name = section.querySelector('h2').textContent.trim();
    const cancel = section.querySelector('[data-action="cancel"]');
    const stop = section.querySelector('[data-action="stop"]');
    const allowance = section.querySelector('.allowance');
    const restriction = section.querySelector('.restriction');
    const waitTime = section.querySelector('.wait-time') || section.querySelector('.state span');
    let timer, started;

    cancel.setAttribute('aria-label', 'Cancel countdown for ' + name);
    cancel.addEventListener('click', () => {
      const expected = started;
      update(site, (record, state, now) => {
        if (!state.pending || record.start !== expected) return;
        // Retain today's balance without charging a break or a cooldown.
        return cancelled(site, state, now);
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
      const state = budget(site, record, now);
      const { remaining, pending, active, cooldownUntil, invalid } = state;
      started = record?.start;
      cancel.hidden = !pending;
      stop.hidden = !active;
      section.classList.toggle('waiting', !!pending);
      if (pending) waitTime.textContent = 'Starts in ' + Math.ceil((record.start - now) / 1000) + 's';
      section.classList.toggle('running', active);

      const seconds = Math.ceil(remaining / 1000);
      const left = seconds % 60 ? Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's' : seconds / 60 + ' min';
      allowance.textContent = invalid ? '' : left + ' left today';
      restriction.hidden = !cooldownUntil && remaining > 0;
      if (invalid) restriction.textContent = 'Can’t verify break time. Blocking is on.';
      else if (!state.limit) restriction.textContent = 'Breaks are off for this site.';
      else if (!remaining) {
        restriction.textContent = 'Daily limit reached. Time resets at midnight.';
      } else if (cooldownUntil) {
        if (!restriction.firstElementChild) {
          restriction.replaceChildren('Request you next break in ', document.createElement('span'));
        }
        restriction.firstElementChild.textContent = clock(cooldownUntil - now);
      } else restriction.textContent = '';
      render(state, record, now);

      const midnight = new Date(now).setHours(24, 0, 0, 0);
      const until = pending ? record.start : active ? record.end : remaining && cooldownUntil;
      const delay = until ? Math.min(1000, until - now) : midnight - now;
      timer = setTimeout(() => paint(record), Math.min(delay, midnight - now));
    }
    signal.addEventListener('abort', () => clearTimeout(timer));
    return observe(site, paint, signal);
  }

  return { sites, defaults, optional, lock, saveLimits, bind, card, clock, showStatus, update, watch };
})();
