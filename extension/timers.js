// Options, toolbar, and content scripts share only absolute deadlines.
// Only an active break needs a timeout. Closing either view doesn't affect it.
const UnreelTimers = (() => {
  'use strict';

  const minute = 60_000;
  const maxMinutes = 30;

  function isActive(value, now) {
    return Number.isSafeInteger(value) && value > now && value <= now + maxMinutes * minute;
  }

  function watch(site, changed) {
    const key = site + 'Until';
    let deadline, timeout, revision = 0;

    function apply(value) {
      clearTimeout(timeout);
      const now = Date.now();
      const next = isActive(value, now) ? value : 0;
      if (next) {
        // A sleeping laptop may suspend the timeout clock. Check wall time
        // periodically during a break, and confirm expiry against storage.
        timeout = setTimeout(() => {
          if (next > Date.now()) apply(next);
          else read();
        }, Math.min(next - now, 15_000));
      }
      if (deadline === next) return;
      deadline = next;
      changed(deadline);
    }

    async function read() {
      clearTimeout(timeout);
      const request = ++revision;
      let value;
      try {
        value = (await chrome.storage.local.get(key))[key];
      } catch {
        value = 0;
      }
      // An earlier read must not override a newer start/stop in another tab.
      if (request === revision) apply(value);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[key]) return;
      revision++;
      apply(changes[key].newValue);
    });
    // A frozen document may have missed a change in another tab.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) read();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) read();
    });
    window.addEventListener('focus', () => {
      if (deadline) read();
    });
    read();
  }

  function stop(site) {
    return chrome.storage.local.remove(site + 'Until');
  }

  function clock(until) {
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    const pad = n => String(n).padStart(2, '0');
    return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
  }

  return { watch, stop, clock, maxMinutes, isActive };
})();
