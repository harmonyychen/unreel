// Registered at document_start for the sites selected in Custom websites.
// Repeated injection also covers tabs that were open when the user saved.
(() => {
  'use strict';

  if (window !== top) return;
  if (typeof globalThis.unreelOptional === 'function') return globalThis.unreelOptional();

  const host = location.hostname.replace(/\.$/, '').replace(/^www\./, '');
  const site = /(^|\.)reddit\.com$/.test(host) ? 'reddit' : /(^|\.)x\.com$/.test(host) ? 'x' : host;
  const screen = document.createElement('dialog');
  screen.id = 'unreel-blocked';
  screen.setAttribute('aria-label', 'Website blocked by Unreel');
  screen.addEventListener('cancel', event => event.preventDefault());

  // A modal lives above regular stacking contexts and makes the page inert.
  // Cover the first paint while local storage resolves, and suppress other
  // top-layer surfaces (including their backdrops) opened later by the page.
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :root {
      background: #000 !important;
      overflow: hidden !important;
      scrollbar-gutter: auto !important;
      color-scheme: only light !important;
    }
    :root > :not(#unreel-blocked),
    :root :is(dialog, [popover], :fullscreen):not(#unreel-blocked),
    :root :not(#unreel-blocked)::backdrop,
    :root::before, :root::after, #unreel-blocked::before, #unreel-blocked::after {
      opacity: 0 !important;
      pointer-events: none !important;
      transition: none !important;
    }
    dialog#unreel-blocked, dialog#unreel-blocked::backdrop {
      all: initial !important;
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      z-index: 2147483647 !important;
      background: #000 !important;
      pointer-events: auto !important;
      touch-action: none !important;
      forced-color-adjust: none !important;
    }
  `);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];

  let enabled, deadline, blocking;
  const mounts = new MutationObserver(place);
  function place() {
    const root = document.documentElement;
    if (!blocking || !root) return;
    if (screen.parentNode !== root) {
      // A disconnected dialog may keep its open attribute but lose modality.
      screen.removeAttribute('open');
      root.append(screen);
    }
    if (!screen.open) screen.showModal();
    // Observe the root and overlay only, never the site's entire live tree.
    mounts.observe(root, { childList: true });
    mounts.observe(screen, { attributes: true, attributeFilter: ['open'] });
  }

  function silence(event) {
    if (event.target instanceof HTMLMediaElement) event.target.pause();
  }

  function intercept(event) {
    event.stopImmediatePropagation();
    if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
  }
  const inputs = ['keydown', 'keyup', 'beforeinput', 'click', 'pointerdown', 'mousedown', 'wheel'];

  function sync() {
    if (enabled === undefined || deadline === undefined) return;
    const block = enabled && deadline <= Date.now();
    if (blocking === block) return;
    blocking = block;
    if (block) {
      if (!document.adoptedStyleSheets.includes(style)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
      }
      for (const type of inputs) window.addEventListener(type, intercept, { capture: true, passive: false });
      document.addEventListener('play', silence, true);
      mounts.observe(document, { childList: true });
      place();
      for (const media of document.querySelectorAll('video, audio')) {
        if (!media.paused) media.pause();
      }
    } else {
      mounts.disconnect();
      for (const type of inputs) window.removeEventListener(type, intercept, true);
      document.removeEventListener('play', silence, true);
      screen.close();
      screen.remove();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== style);
    }
  }

  function configure(limits) {
    const limit = limits?.[site];
    enabled = Number.isInteger(limit) && limit >= 0 && limit <= 30;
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
  addEventListener('pageshow', refresh);
  refresh();
})();
