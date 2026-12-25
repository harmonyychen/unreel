const Websites = (() => {
  'use strict';

  const id = 'unreel-websites';
  const files = ['timers.js', 'optional.js'];
  // Preserve existing feed timers and permissions when a domain is added again.
  const feeds = new Map([['reddit', 'reddit.com'], ['x', 'x.com']]);
  const domain = site => feeds.get(site) ?? site;
  const standalone = host => host === 'localhost' || /^\d+(?:\.\d+){3}$/.test(host);

  function normalize(input) {
    const text = typeof input === 'string' ? input.trim() : '';
    const invalid = 'Enter a website like example.com or paste its full web address.';
    if (!text || /[\\\u0000-\u001f\u007f]/.test(text)) throw new Error(invalid);
    if (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^https?:\/\//i.test(text) &&
        !/^[\w.-]+:\d+(?:[/?#]|$)/.test(text)) {
      throw new Error('Use a domain name or a link starting with http:// or https://.');
    }

    // Validate the authority before URL parsing can silently repair it. A
    // pasted path or query is never part of a permission or a storage key.
    const authority = text.replace(/^https?:\/\//i, '').split(/[/?#]/, 1)[0];
    if (!authority || /[@*%\s]/.test(authority)) {
      throw new Error('Enter one website without sign-in details, spaces or wildcards.');
    }
    let host;
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
      host = url.hostname.replace(/\.$/, '').replace(/^www\./, '');
    } catch {
      throw new Error(invalid);
    }
    // Chrome grants host access across ports. Never invent a www alias for
    // loopback or numeric addresses, and reject shortened numeric URL syntax.
    if (standalone(host)) {
      if (authority.toLowerCase().replace(/:\d+$/, '') !== host) throw new Error(invalid);
      return host;
    }
    const labels = host.split('.');
    if (host.length > 249 || host.startsWith('www.') || labels.length < 2 ||
        labels.some(label => !/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(label)) ||
        !/^(?:[a-z]{2,63}|xn--[a-z\d-]+)$/.test(labels.at(-1))) {
      throw new Error(invalid);
    }
    if (host === 'chromewebstore.google.com') {
      throw new Error('Chrome does not allow extensions to block the Chrome Web Store.');
    }
    for (const [site, hostname] of feeds) {
      if (host === hostname || host.endsWith('.' + hostname)) return site;
    }
    return host;
  }

  function originsFor(sites) {
    const origins = new Set();
    for (const site of sites) {
      if (feeds.has(site)) {
        origins.add('*://*.' + domain(site) + '/*');
      } else {
        const host = normalize(site);
        origins.add('*://' + host + '/*');
        if (!standalone(host)) origins.add('*://www.' + host + '/*');
      }
    }
    return [...origins].sort();
  }

  async function request(sites) {
    // Keep the permission prompt in the original Save click's user gesture.
    const origins = originsFor(sites);
    return origins.length ? chrome.permissions.request({ origins }) : true;
  }

  async function register(sites) {
    const matches = originsFor(sites);
    // One persistent registration lets Chrome swap the entire list atomically.
    const [current] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    const script = { id, matches, js: files, runAt: 'document_start', persistAcrossSessions: true };
    if (!matches.length) {
      if (current) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    } else if (!current) {
      await chrome.scripting.registerContentScripts([script]);
    } else if (current.matches.slice().sort().join() !== matches.join() ||
               current.js.join() !== files.join() || current.runAt !== script.runAt ||
               current.persistAcrossSessions === false) {
      await chrome.scripting.updateContentScripts([script]);
    }
  }

  async function release(previous, sites) {
    const keep = originsFor(sites);
    const unused = originsFor(previous).filter(origin => !keep.includes(origin));
    if (unused.length) await chrome.permissions.remove({ origins: unused });
  }

  // Register before saving so a denied registration never changes live timers.
  // The new scripts stay inactive until the matching storage keys exist.
  async function sync(sites, previous, save) {
    try {
      await register(sites);
      await save();
    } catch (error) {
      await register(previous);
      await release(sites, previous);
      throw error;
    }
    await release(previous, sites);
    await activate(sites);
  }

  // Registered scripts apply to future navigations. Activate open tabs too.
  async function activate(sites) {
    const matches = originsFor(sites);
    if (!matches.length) return;
    const tabs = await chrome.tabs.query({ url: matches });
    await Promise.all(tabs.map(async tab => {
      if (tab.discarded || tab.id == null) return;
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files, injectImmediately: true });
      } catch {
        // A matching tab may close, navigate away or contain a restricted page.
      }
    }));
  }

  // Unpacked reloads can clear registrations while leaving storage intact.
  // Only restore sites that already have access. Never request it on startup.
  async function restore() {
    const { dailyLimits = {} } = await chrome.storage.local.get('dailyLimits');
    const sites = Object.keys(dailyLimits).filter(site => site !== 'instagram' && site !== 'linkedin');
    if (!sites.length) return;
    const allowed = await Promise.all(sites.map(site =>
      chrome.permissions.contains({ origins: originsFor([site]) })));
    const granted = sites.filter((_, i) => allowed[i]);
    await register(granted);
    await activate(granted);
  }

  return { domain, normalize, request, sync, release, restore };
})();
