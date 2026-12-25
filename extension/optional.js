// Registered at document_start and injected once into already open tabs.
(() => {
  'use strict';

  if (window !== top) return;
  if (typeof globalThis.unreelOptional === 'function') return globalThis.unreelOptional();

  const host = location.hostname.replace(/\.$/, '');
  const reddit = /(^|\.)reddit\.com$/.test(host);
  const x = /(^|\.)x\.com$/.test(host);
  const site = reddit ? 'reddit' : x ? 'x' : host.replace(/^www\./, '');
  const feed = reddit ? 'shreddit-feed, #siteTable, [role="feed"]' :
    x ? '[data-testid="primaryColumn"], [role="feed"]' : null;
  let deadline, limit, target, blocking = false;

  function blockedRoute() {
    const path = location.pathname.replace(/\/+$/, '');
    if (reddit) {
      // A listing can be sorted. Deeper routes such as comments, wiki and search stay open.
      if (/^(chat|mod|support)\./.test(host)) return false;
      return /^(?:\/r\/[^/]+)?(?:\/(?:home|best|hot|top|new|rising|controversial|gilded|popular|all|explore))?$/i.test(path);
    }
    if (x) return /^(?:\/home|\/explore(?:\/.*)?)?$/i.test(path);
    return true;
  }

  // Put the notice beside the hidden content. Removing it restores the site's
  // own styles, even if they changed during a block. Never rewrite page HTML.
  const notice = document.createElement('div');
  notice.id = 'unreel-blocked';
  notice.setAttribute('role', 'status');
  const title = document.createElement('strong');
  const help = document.createElement('span');
  title.textContent = (reddit ? 'Reddit feed' : x ? 'X feed' : host) + ' blocked by Unreel';
  notice.append(title, help);
  const style = new CSSStyleSheet();
  style.replaceSync(`
    #unreel-blocked + * { display: none !important; }
    #unreel-blocked {
      all: initial;
      display: block;
      box-sizing: border-box;
      width: min(100%, 480px);
      margin: 48px auto;
      padding: 24px;
      border: 1px solid #dde6dd;
      border-radius: 18px;
      background: #f5f8f4;
      color: #50665b;
      font: 500 15px/1.5 system-ui, sans-serif;
      overflow-wrap: anywhere;
    }
    #unreel-blocked strong, #unreel-blocked span { all: unset; display: block; }
    #unreel-blocked strong { color: #174d39; font: 700 20px/1.3 system-ui, sans-serif; margin-bottom: 8px; }
    @media (prefers-color-scheme: dark) {
      #unreel-blocked { color: #b8cec1; background: #1c3027; border-color: #355242; }
      #unreel-blocked strong { color: #a6edc3; }
    }
  `);

  function place() {
    if (!blocking || !document.body) return;
    // During hydration the main column or even the body may be replaced.
    // Prefer only the feed once available, leaving site navigation intact.
    if (target?.isConnected && notice.nextElementSibling === target && (!feed || target.matches(feed))) return;
    target = (feed && (document.querySelector(feed) || document.querySelector('main, [role="main"]'))) ||
      document.body;
    if (notice.nextElementSibling !== target) {
      target.before(notice);
      for (const media of target.querySelectorAll('video, audio')) {
        if (!media.paused) media.pause();
      }
    }
  }

  function silence(event) {
    if (event.target instanceof HTMLMediaElement && target?.contains(event.target)) event.target.pause();
  }

  const mounts = new MutationObserver(place);
  function sync() {
    // Read the timer first so opening a page mid-break leaves its DOM untouched.
    if (deadline === undefined) return;
    const enabled = Number.isInteger(limit) && limit >= 0 && limit <= 30;
    const block = enabled && deadline <= Date.now() && blockedRoute();
    if (block) {
      const text = limit === 0 ? 'Breaks are off for this site. Check your daily limit in Unreel’s Options.' :
        'For a break, right-click the Unreel extension, choose Options, then select Start break.';
      if (help.textContent !== text) help.textContent = text;
    }
    if (block === blocking) return;
    blocking = block;
    if (block) {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
      document.addEventListener('play', silence, true);
      mounts.observe(document, { childList: true, subtree: true });
      place();
    } else {
      document.removeEventListener('play', silence, true);
      mounts.disconnect();
      notice.remove();
      target = null;
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== style);
    }
  }

  function configure(limits) {
    limit = limits?.[site];
    sync();
  }

  let revision = 0;
  async function refresh() {
    const request = ++revision;
    const { dailyLimits } = await chrome.storage.local.get('dailyLimits');
    if (request === revision) configure(dailyLimits);
  }
  globalThis.unreelOptional = refresh;
  UnreelTimers.watch(site, until => {
    deadline = until;
    sync();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.dailyLimits) return;
    revision++;
    configure(changes.dailyLimits.newValue);
  });
  navigation.addEventListener('currententrychange', sync);
  addEventListener('pageshow', refresh);
  refresh();
})();
