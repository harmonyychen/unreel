// The popup and each content script share absolute deadlines, never a counter.
// Only an active break needs a timeout. Closing the popup doesn't affect it.
const UnreelTimers = (() => {
  'use strict';

  const minute = 60_000;
  const maxMinutes = 30;

  function watch(site, changed) {
    const key = site + 'Until';
    let deadline, timeout, revision = 0;

    function apply(value) {
      clearTimeout(timeout);
      const remaining = Number.isSafeInteger(value) ? value - Date.now() : 0;
      const next = remaining > 0 && remaining <= maxMinutes * minute ? value : 0;
      if (next) {
        // A sleeping laptop may suspend the timeout clock. Check wall time
        // periodically during a break, and confirm expiry against storage.
        timeout = setTimeout(() => {
          if (next > Date.now()) apply(next);
          else read();
        }, Math.min(remaining, 15_000));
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

  function set(site, minutes) {
    const key = site + 'Until';
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > maxMinutes) {
      return chrome.storage.local.remove(key);
    }
    return chrome.storage.local.set({ [key]: Date.now() + minutes * minute });
  }

  return { watch, set, maxMinutes };
})();
