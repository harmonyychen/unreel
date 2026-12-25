// Keep just the most recent break and the time already spent on its start day.
// No background job is needed when a break, cooldown or calendar day ends.
const UnreelTimers = (() => {
  'use strict';

  const minute = 60_000;
  const maxMinutes = 5;
  const dailyMs = 30 * minute;
  const cooldownMs = 30 * minute;
  const key = site => site + 'Break';

  function status(record, now = Date.now()) {
    if (record === undefined) return { remaining: dailyMs, active: false, cooldownUntil: 0 };
    const { site, start, end, spent } = record || {};
    if ((site !== 'instagram' && site !== 'linkedin') ||
        ![start, end, spent].every(Number.isSafeInteger) ||
        start < 0 || start > now || end < start || end - start > maxMinutes * minute ||
        spent < 0 || spent + (end - start) > dailyMs) {
      return { invalid: true, remaining: 0, active: false, cooldownUntil: 0 };
    }

    // Local midnight may be 23 or 25 hours after the previous one. Only the
    // part of an overnight break that falls on the new day counts toward it.
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    const earlier = start >= midnight ? spent : 0;
    const elapsed = Math.max(0, Math.min(now, end) - Math.max(start, midnight));
    return {
      remaining: dailyMs - earlier - elapsed,
      active: now < end,
      cooldownUntil: end <= now && end + cooldownMs > now ? end + cooldownMs : 0,
    };
  }

  async function read(site) {
    const name = key(site);
    const value = (await chrome.storage.local.get(name))[name];
    return value === undefined || value?.site === site ? value : null;
  }

  function observe(site, changed) {
    const name = key(site);
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      let value;
      try {
        value = await read(site);
      } catch {
        value = null; // Storage unavailable. Keep the feeds blocked.
      }
      if (request === revision) changed(value);
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[name]) return;
      revision++;
      const value = changes[name].newValue;
      changed(value === undefined || value?.site === site ? value : null);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) refresh();
    });
    window.addEventListener('focus', refresh);
    refresh();
    return refresh;
  }

  // Content scripts only need to wake while their own site is on a break.
  function watch(site, changed) {
    let deadline, timeout;
    const refresh = observe(site, apply);
    function apply(record) {
      clearTimeout(timeout);
      const now = Date.now();
      const next = record?.site === site && status(record, now).active ? record.end : 0;
      if (next) {
        // Check wall time after sleep. Confirm expiry against storage in case
        // a restored tab missed a change while it was frozen.
        timeout = setTimeout(() => {
          if (Date.now() < next) apply(record);
          else refresh();
        }, Math.min(next - now, 15_000));
      }
      if (deadline === next) return;
      deadline = next;
      changed(deadline);
    }
  }

  return { minute, maxMinutes, dailyMs, cooldownMs, key, status, read, observe, watch };
})();
