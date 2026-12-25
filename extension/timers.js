// Keep just the most recent break and the time already spent on its request day.
// No background job is needed when a break, cooldown or calendar day ends.
globalThis.UnreelTimers ??= (() => {
  'use strict';

  const minute = 60_000;
  const maxMinutes = 5;
  const waitMs = 10_000;
  const dailyMs = 30 * minute;
  const cooldownMs = 30 * minute;
  const key = site => site + 'Break';

  function status(record, now = Date.now()) {
    if (record === undefined) return { remaining: dailyMs, active: false, cooldownUntil: 0 };
    // Older records have no request time and cannot authorize a future start.
    const { site, start, end, spent, requestedAt = start, cancelled } = record || {};
    if (typeof site !== 'string' ||
        (!['instagram', 'linkedin', 'reddit', 'x', 'localhost'].includes(site) && !site.includes('.')) ||
        ![requestedAt, start, end, spent].every(Number.isSafeInteger) ||
        requestedAt < 0 || requestedAt > now ||
        (record.requestedAt !== undefined && start - requestedAt !== waitMs) ||
        (cancelled && (start !== end || start !== requestedAt)) ||
        end < start || end - start > maxMinutes * minute ||
        spent < 0 || spent + (end - start) > dailyMs) {
      return { invalid: true, remaining: 0, active: false, cooldownUntil: 0 };
    }

    // Local midnight may be 23 or 25 hours after the previous one. Only the
    // part of an overnight break that falls on the new day counts toward it.
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    // A countdown spanning midnight must not carry yesterday's usage forward.
    const earlier = requestedAt >= midnight ? spent : 0;
    const elapsed = Math.max(0, Math.min(now, end) - Math.max(start, midnight));
    return {
      remaining: dailyMs - earlier - elapsed,
      pending: now < start,
      active: start <= now && now < end,
      cooldownUntil: !cancelled && end <= now && end + cooldownMs > now ? end + cooldownMs : 0,
    };
  }

  async function read(site) {
    const name = key(site);
    const value = (await chrome.storage.local.get(name))[name];
    return value === undefined || value?.site === site ? value : null;
  }

  function observe(site, changed, signal) {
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
      if (request === revision && !signal?.aborted) changed(value);
    }
    function receive(changes, area) {
      if (area !== 'local' || !changes[name]) return;
      revision++;
      const value = changes[name].newValue;
      changed(value === undefined || value?.site === site ? value : null);
    }
    chrome.storage.onChanged.addListener(receive);
    signal?.addEventListener('abort', () => chrome.storage.onChanged.removeListener(receive));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    }, { signal });
    window.addEventListener('pageshow', event => {
      if (event.persisted) refresh();
    }, { signal });
    window.addEventListener('focus', refresh, { signal });
    refresh();
    return refresh;
  }

  // No Options tab or background worker is needed. Each open site wakes at
  // its scheduled start and expiry, checking for cancellations and stale tabs.
  function watch(site, changed) {
    let deadline, timeout;
    const refresh = observe(site, apply);
    function apply(record) {
      clearTimeout(timeout);
      const now = Date.now();
      const state = status(record, now);
      const next = state.active ? record.end : 0;
      const boundary = state.pending ? record.start : next;
      if (boundary) {
        timeout = setTimeout(() => {
          if (Date.now() < boundary) apply(record);
          else refresh();
        }, Math.min(boundary - now, 15_000));
      }
      if (deadline === next) return;
      deadline = next;
      changed(deadline);
    }
  }

  return { minute, maxMinutes, waitMs, dailyMs, cooldownMs, key, status, read, observe, watch };
})();
